/**
 * DPoP (RFC 9449, Roadmap Phase 3.5): sender-constrained access tokens.
 * Proof JWT (typ=DPoP, jwk header) bound to a request (htm/htu) and a token
 * (cnf.jkt thumbprint / ath). Stolen tokens become inert without the proof key.
 * Uses jose (already a @faltu/utils dependency).
 */

import { SignJWT, jwtVerify, exportJWK, importJWK, calculateJwkThumbprint, decodeProtectedHeader } from 'jose';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from './error.js';

export interface DpopPayload {
  htm: string;
  htu: string;
  iat: number;
  jti: string;
  nonce?: string;
  ath?: string;
}

const DEFAULT_CLOCK_TOLERANCE_SEC = 300; // ±5min

/** Build a DPoP proof JWT for a request (client side / tests). */
export async function createDpopProof(opts: {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  htm: string;
  htu: string;
  nonce?: string;
  jti?: string;
  ath?: string;
  now?: number;
}): Promise<string> {
  const jwk = await exportJWK(opts.publicKey);
  const payload: DpopPayload = {
    htm: opts.htm,
    htu: opts.htu,
    iat: opts.now ?? Math.floor(Date.now() / 1000),
    jti: opts.jti ?? crypto.randomUUID(),
    ...(opts.nonce ? { nonce: opts.nonce } : {}),
    ...(opts.ath ? { ath: opts.ath } : {}),
  };
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'ES256', typ: 'DPoP', jwk })
    .sign(opts.privateKey);
}

/** RFC 7638 thumbprint of the proof key — must equal the token's cnf.jkt. */
export async function jwkThumbprint(jwk: Awaited<ReturnType<typeof exportJWK>>): Promise<string> {
  return calculateJwkThumbprint(jwk);
}

/**
 * Verify a DPoP proof against the actual request + access token binding.
 * Throws DpopError with a `code` on each failure mode.
 */
export async function verifyDpopProof(opts: {
  proof: string;
  expectedHtm: string;
  expectedHtu: string;
  /** access token sha-256 hash (b64url) — required when access token bound */
  accessTokenHash?: string;
  clockToleranceSec?: number;
  /** challenge nonce validator (monolith wires Redis) */
  nonceValidator?: (nonce: string | undefined) => Promise<boolean>;
  /** Atomically reserve the proof jti for the full accepted proof lifetime. */
  rememberJti?: (jti: string, ttlSec: number) => Promise<boolean | void>;
  /** Replay guard retained for pure callers/tests; middleware uses rememberJti atomically. */
  seenJti?: (jti: string) => Promise<boolean>;
}): Promise<{ jkt: string; payload: DpopPayload }> {
  const header = decodeProtectedHeader(opts.proof);
  if (header.typ !== 'DPoP') {
    throw dpopError('NOT_DPOP', 'header typ must be DPoP');
  }
  const jwk = header.jwk;
  if (!jwk) {
    throw dpopError('NO_JWK', 'public key in header jwk required');
  }
  // ponytail: alg pinned to ES256 — extend list as key types ship
  const { payload: untyped } = await jwtVerify(opts.proof, await importJWK(jwk, 'ES256'), {
    algorithms: ['ES256'],
  });
  const payload = untyped as unknown as DpopPayload;
  if (payload.htm !== opts.expectedHtm) {
    throw dpopError('HTM_MISMATCH', 'htm must match request method');
  }
  if (payload.htu !== opts.expectedHtu) {
    throw dpopError('HTU_MISMATCH', 'htu must match request URL');
  }
  if (typeof payload.iat !== 'number') {
    throw dpopError('NO_IAT', 'iat required');
  }
  const tolerance = (opts.clockToleranceSec ?? DEFAULT_CLOCK_TOLERANCE_SEC) * 1000;
  if (Math.abs(Date.now() - payload.iat * 1000) > tolerance) {
    throw dpopError('STALE_PROOF', 'iat outside tolerance window');
  }
  if (opts.nonceValidator && !(await opts.nonceValidator(payload.nonce))) {
    throw dpopError('BAD_NONCE', 'nonce rejected');
  }
  if (opts.seenJti && (await opts.seenJti(payload.jti))) {
    throw dpopError('REPLAY', 'jti already used');
  }
  if (opts.accessTokenHash && payload.ath !== opts.accessTokenHash) {
    throw dpopError('ATH_MISMATCH', 'ath must hash the access token');
  }
  return { jkt: await calculateJwkThumbprint(jwk), payload };
}

export class DpopError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'DpopError';
    this.code = code;
  }
}

function dpopError(code: string, message: string): DpopError {
  return new DpopError(code, message);
}

export interface RequireDpopOpts {
  /** Resolve the access token's bound proof key thumbprint (cnf.jkt claim). */
  proofKeyToJkt: (token: string) => Promise<string | null>;
  /** Replay guard: true when jti already seen. */
  seenJti?: (jti: string) => Promise<boolean>;
  /** Atomically SET-NX a used jti. Return false when another request already claimed it. */
  rememberJti?: (jti: string, ttlSec: number) => Promise<boolean | void>;
  /** Challenge nonce validator (server nonces for high-security endpoints). */
  nonceValidator?: (nonce: string | undefined) => Promise<boolean>;
  clockToleranceSec?: number;
  /** Build the expected htu (request URL). Defaults to protocol://host+originalUrl; override behind proxies. */
  htu?: (req: Request) => string;
}

/**
 * RFC 9449 enforcement middleware: `Authorization: DPoP <token>` plus a
 * `DPoP` proof header bound to method, URL, and the access token (ath).
 * Fails closed — missing scheme, bad proof, or key mismatch → 401/403.
 */
export function requireDpop(opts: RequireDpopOpts) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = req.headers['authorization'];
      if (typeof auth !== 'string' || !auth.startsWith('DPoP ')) {
        throw new AppError(401, 'DPOP_REQUIRED', 'DPoP scheme authorization required');
      }
      const token = auth.slice('DPoP '.length).trim();
      const proof = req.headers['dpop'];
      if (typeof proof !== 'string' || !proof) {
        throw new AppError(401, 'DPOP_PROOF_MISSING', 'DPoP proof header required');
      }
      const htu = opts.htu ? opts.htu(req) : `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl ?? req.url}`;
      const verified = await verifyDpopProof({
        proof,
        expectedHtm: req.method,
        expectedHtu: htu,
        nonceValidator: opts.nonceValidator,
        // Do not perform a non-atomic read-before-write in middleware. The SET-NX below is the replay authority.
        clockToleranceSec: opts.clockToleranceSec,
      });
      const tokenJkt = await opts.proofKeyToJkt(token);
      if (!tokenJkt || tokenJkt !== verified.jkt) {
        throw new AppError(401, 'DPOP_JKT_MISMATCH', 'proof key not bound to access token');
      }
      if (opts.rememberJti) {
        const seconds = (opts.clockToleranceSec ?? DEFAULT_CLOCK_TOLERANCE_SEC) * 2;
        const claimed = await opts.rememberJti(verified.payload.jti, Math.max(1, Math.ceil(seconds)));
        if (claimed === false) throw new DpopError('REPLAY', 'jti already used');
      } else if (opts.seenJti) {
        if (await opts.seenJti(verified.payload.jti)) throw new DpopError('REPLAY', 'jti already used');
      }
      next();
    } catch (e) {
      if (e instanceof DpopError) {
        next(new AppError(401, `DPOP_${e.code}`, e.message));
        return;
      }
      next(e);
    }
  };
}

function decodeJwtPayload(proof: string): { jti: string } {
  const parts = proof.split('.');
  if (parts.length < 2) throw dpopError('MALFORMED_PROOF', 'proof must be a JWT');
  const segment = parts[1] ?? '';
  const payload = JSON.parse(atob(segment.replaceAll('-', '+').replaceAll('_', '/'))) as {
    jti?: string;
  };
  if (typeof payload.jti !== 'string') throw dpopError('NO_JTI', 'jti required');
  return { jti: payload.jti };
}
