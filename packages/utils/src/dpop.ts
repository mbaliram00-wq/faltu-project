/**
 * DPoP (RFC 9449, Roadmap Phase 3.5): sender-constrained access tokens.
 * Proof JWT (typ=DPoP, jwk header) bound to a request (htm/htu) and a token
 * (cnf.jkt thumbprint / ath). Stolen tokens become inert without the proof key.
 * Uses jose (already a @faltu/utils dependency).
 */

import { SignJWT, jwtVerify, exportJWK, importJWK, calculateJwkThumbprint, decodeProtectedHeader } from 'jose';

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
  /** replay guard: return true when jti already seen */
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
