import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { exportJWK } from 'jose';
import { createDpopProof, verifyDpopProof, jwkThumbprint, DpopError, requireDpop } from './dpop.js';

async function keyPair() {
  return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
}

async function sha256B64url(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

describe('dpop', () => {
  it('creates + verifies a proof, returns stable jkt', async () => {
    const { privateKey, publicKey } = await keyPair();
    const proof = await createDpopProof({
      privateKey,
      publicKey,
      htm: 'POST',
      htu: 'https://api.faltu.app/orders',
    });
    const r1 = await verifyDpopProof({ proof, expectedHtm: 'POST', expectedHtu: 'https://api.faltu.app/orders' });
    const r2 = await verifyDpopProof({ proof, expectedHtm: 'POST', expectedHtu: 'https://api.faltu.app/orders' });
    expect(r1.payload.htm).toBe('POST');
    expect(r1.jkt).toBe(r2.jkt);
  });

  it('rejects wrong method or URL', async () => {
    const { privateKey, publicKey } = await keyPair();
    const proof = await createDpopProof({ privateKey, publicKey, htm: 'GET', htu: 'https://a/1' });
    await expect(verifyDpopProof({ proof, expectedHtm: 'POST', expectedHtu: 'https://a/1' })).rejects.toMatchObject({ code: 'HTM_MISMATCH' });
    await expect(verifyDpopProof({ proof, expectedHtm: 'GET', expectedHtu: 'https://a/2' })).rejects.toMatchObject({ code: 'HTU_MISMATCH' });
  });

  it('rejects stale proofs outside tolerance', async () => {
    const { privateKey, publicKey } = await keyPair();
    const proof = await createDpopProof({
      privateKey,
      publicKey,
      htm: 'GET',
      htu: 'https://a/1',
      now: Math.floor(Date.now() / 1000) - 600, // 10min ago
    });
    await expect(verifyDpopProof({ proof, expectedHtm: 'GET', expectedHtu: 'https://a/1' })).rejects.toMatchObject({ code: 'STALE_PROOF' });
  });

  it('rejects replayed jti via seenJti', async () => {
    const { privateKey, publicKey } = await keyPair();
    const jti = 'fixed-jti';
    const proof = await createDpopProof({ privateKey, publicKey, htm: 'GET', htu: 'https://a/1', jti });
    const seen = new Set<string>();
    await verifyDpopProof({
      proof,
      expectedHtm: 'GET',
      expectedHtu: 'https://a/1',
      seenJti: async (j) => {
        if (seen.has(j)) return true;
        seen.add(j);
        return false;
      },
    });
    await expect(
      verifyDpopProof({
        proof,
        expectedHtm: 'GET',
        expectedHtu: 'https://a/1',
        seenJti: async (j) => seen.has(j),
      }),
    ).rejects.toMatchObject({ code: 'REPLAY' });
  });

  it('rejects nonce failure and ath mismatch', async () => {
    const { privateKey, publicKey } = await keyPair();
    const proof = await createDpopProof({ privateKey, publicKey, htm: 'GET', htu: 'https://a/1', nonce: 'n1' });
    await expect(
      verifyDpopProof({ proof, expectedHtm: 'GET', expectedHtu: 'https://a/1', nonceValidator: async () => false }),
    ).rejects.toMatchObject({ code: 'BAD_NONCE' });

    const athProof = await createDpopProof({ privateKey, publicKey, htm: 'GET', htu: 'https://a/1', ath: 'tok' });
    await expect(
      verifyDpopProof({ proof: athProof, expectedHtm: 'GET', expectedHtu: 'https://a/1', accessTokenHash: 'other' }),
    ).rejects.toMatchObject({ code: 'ATH_MISMATCH' });
  });

  it('ath matches sha-256 of the access token', async () => {
    const { privateKey, publicKey } = await keyPair();
    const token = 'access-token-value';
    const ath = await sha256B64url(token);
    const proof = await createDpopProof({ privateKey, publicKey, htm: 'GET', htu: 'https://a/1', ath });
    const r = await verifyDpopProof({ proof, expectedHtm: 'GET', expectedHtu: 'https://a/1', accessTokenHash: ath });
    expect(r.payload.ath).toBe(ath);
  });

  it('jwkThumbprint is deterministic', async () => {
    const { publicKey } = await keyPair();
    const jwk = await crypto.subtle.exportKey('jwk', publicKey);
    expect(await jwkThumbprint(jwk)).toBe(await jwkThumbprint(jwk));
  });
});

describe('requireDpop middleware', () => {
  it('passes through on valid proof bound to token + request', async () => {
    const { privateKey, publicKey } = await keyPair();
    const token = 'access-token-abc';
    const ath = await sha256B64url(token);
    const proof = await createDpopProof({
      privateKey,
      publicKey,
      htm: 'POST',
      htu: 'http://localhost:3000/payments/checkout',
      ath,
    });
    const seen: string[] = [];
    const jkt = await jwkThumbprint(await exportJWK(publicKey));
    const mw = requireDpop({
      proofKeyToJkt: () => Promise.resolve(jkt),
      seenJti: async (jti: string) => seen.includes(jti),
      rememberJti: async (jti: string) => { seen.push(jti); return true; },
      htu: () => 'http://localhost:3000/payments/checkout',
    });
    const req = {
      method: 'POST',
      url: '/payments/checkout',
      headers: { authorization: `DPoP ${token}`, dpop: proof },
      originalUrl: 'http://localhost:3000/payments/checkout',
    } as unknown as Request;
    const next = vi.fn();
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(seen).toHaveLength(1);
  });

  it('rejects a concurrent duplicate proof using atomic rememberJti', async () => {
    const { privateKey, publicKey } = await keyPair();
    const token = 'access-token-atomic';
    const ath = await sha256B64url(token);
    const proof = await createDpopProof({ privateKey, publicKey, htm: 'POST', htu: 'http://localhost:3000/orders', ath, jti: 'atomic-jti' });
    const jkt = await jwkThumbprint(await exportJWK(publicKey));
    const seen = new Set<string>();
    const rememberJti = async (jti: string, ttl: number) => {
      expect(ttl).toBeGreaterThan(0);
      if (seen.has(jti)) return false;
      seen.add(jti);
      return true;
    };
    const mw = requireDpop({ proofKeyToJkt: async () => jkt, rememberJti, htu: () => 'http://localhost:3000/orders' });
    const req = { method: 'POST', url: '/orders', headers: { authorization: `DPoP ${token}`, dpop: proof }, originalUrl: 'http://localhost:3000/orders' } as unknown as Request;
    const first = vi.fn();
    await mw(req, {} as Response, first);
    expect(first).toHaveBeenCalledWith();
    const second = vi.fn();
    await mw(req, {} as Response, second);
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ code: 'DPOP_REPLAY' }));
  });

  it('rejects when authorization header is missing or not DPoP scheme', async () => {
    const mw = requireDpop({ proofKeyToJkt: () => Promise.resolve(null) });
    const next = vi.fn();
    await mw({ method: 'GET', url: '/x', headers: {} } as unknown as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'DPOP_REQUIRED' }));
  });

  it('rejects when proof jkt does not match token cnf.jkt', async () => {
    const { privateKey, publicKey } = await keyPair();
    const token = 'access-token-abc';
    const ath = await sha256B64url(token);
    const proof = await createDpopProof({
      privateKey,
      publicKey,
      htm: 'POST',
      htu: 'http://localhost:3000/payments/checkout',
      ath,
    });
    const mw = requireDpop({
      proofKeyToJkt: () => Promise.resolve('different-jkt'),
      htu: () => 'http://localhost:3000/payments/checkout',
    });
    const req = {
      method: 'POST',
      url: '/payments/checkout',
      headers: { authorization: `DPoP ${token}`, dpop: proof },
      originalUrl: 'http://localhost:3000/payments/checkout',
    } as unknown as Request;
    const next = vi.fn();
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'DPOP_JKT_MISMATCH' }));
  });
});
