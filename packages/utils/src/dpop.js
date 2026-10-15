/**
 * DPoP (RFC 9449, Roadmap Phase 3.5): sender-constrained access tokens.
 * Proof JWT (typ=DPoP, jwk header) bound to a request (htm/htu) and a token
 * (cnf.jkt thumbprint / ath). Stolen tokens become inert without the proof key.
 * Uses jose (already a @faltu/utils dependency).
 */
import { SignJWT, jwtVerify, exportJWK, importJWK, calculateJwkThumbprint, decodeProtectedHeader } from 'jose';
import { AppError } from './error.js';
const DEFAULT_CLOCK_TOLERANCE_SEC = 300; // ±5min
/** Build a DPoP proof JWT for a request (client side / tests). */
export async function createDpopProof(opts) {
    const jwk = await exportJWK(opts.publicKey);
    const payload = {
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
export async function jwkThumbprint(jwk) {
    return calculateJwkThumbprint(jwk);
}
/**
 * Verify a DPoP proof against the actual request + access token binding.
 * Throws DpopError with a `code` on each failure mode.
 */
export async function verifyDpopProof(opts) {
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
    const payload = untyped;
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
    code;
    constructor(code, message) {
        super(message);
        this.name = 'DpopError';
        this.code = code;
    }
}
function dpopError(code, message) {
    return new DpopError(code, message);
}
/**
 * RFC 9449 enforcement middleware: `Authorization: DPoP <token>` plus a
 * `DPoP` proof header bound to method, URL, and the access token (ath).
 * Fails closed — missing scheme, bad proof, or key mismatch → 401/403.
 */
export function requireDpop(opts) {
    return async (req, res, next) => {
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
            const proofJkt = (await verifyDpopProof({
                proof,
                expectedHtm: req.method,
                expectedHtu: htu,
                nonceValidator: opts.nonceValidator,
                seenJti: opts.seenJti,
                clockToleranceSec: opts.clockToleranceSec,
            })).jkt;
            if (opts.rememberJti) {
                const jti = decodeJwtPayload(proof).jti;
                await opts.rememberJti(jti);
            }
            const tokenJkt = await opts.proofKeyToJkt(token);
            if (!tokenJkt || tokenJkt !== proofJkt) {
                throw new AppError(401, 'DPOP_JKT_MISMATCH', 'proof key not bound to access token');
            }
            next();
        }
        catch (e) {
            if (e instanceof DpopError) {
                next(new AppError(401, `DPOP_${e.code}`, e.message));
                return;
            }
            next(e);
        }
    };
}
function decodeJwtPayload(proof) {
    const parts = proof.split('.');
    if (parts.length < 2)
        throw dpopError('MALFORMED_PROOF', 'proof must be a JWT');
    const segment = parts[1] ?? '';
    const payload = JSON.parse(atob(segment.replaceAll('-', '+').replaceAll('_', '/')));
    if (typeof payload.jti !== 'string')
        throw dpopError('NO_JTI', 'jti required');
    return { jti: payload.jti };
}
//# sourceMappingURL=dpop.js.map