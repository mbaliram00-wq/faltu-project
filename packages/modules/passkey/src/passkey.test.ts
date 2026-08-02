import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  PasskeyService,
  memPasskeyKv,
  PasskeyError,
  type PasskeyCredential,
} from './index.js';

// orchestration tests — WebAuthn crypto is the lib's job; we mock it to
// exercise challenge lifecycle, credential storage, and counter flow.
vi.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: vi.fn(async (o: { challenge: string }) => ({ challenge: o.challenge, rp: {}, user: {} })),
  verifyRegistrationResponse: vi.fn(async (o: unknown) => {
    const input = o as { response: { response: { transports?: string[] } } };
    void input;
    return {
      verified: true,
      registrationInfo: {
        credential: {
          id: 'cred-1',
          publicKey: new Uint8Array([1, 2, 3]),
          counter: 5,
        },
      },
    };
  }),
  generateAuthenticationOptions: vi.fn(async (o: unknown) => ({ challenge: (o as { challenge: string }).challenge, allowCredentials: (o as { allowCredentials: unknown[] }).allowCredentials })),
  verifyAuthenticationResponse: vi.fn(async (o: unknown) => {
    const input = o as { credential: { counter: number } };
    return {
      verified: true,
      authenticationInfo: { newCounter: input.credential.counter + 1 },
    };
  }),
}));

describe('PasskeyService', () => {
  const config = { rpId: 'localhost', rpName: 'WerOne', origin: 'http://localhost:3000' };
  let kv: ReturnType<typeof memPasskeyKv>;
  let svc: PasskeyService;

  beforeEach(() => {
    kv = memPasskeyKv();
    svc = new PasskeyService(kv, config);
  });

  it('registration options store one-shot challenge', async () => {
    const opts = await svc.registrationOptions({ userId: 'u1', userName: 'alice' });
    const challenge = (opts as { challenge: string }).challenge;
    expect(challenge).toBeTruthy();
    // challenge consumed on verify
    await expect(
      svc.registrationVerify({
        response: {} as never,
        expectedChallenge: challenge,
        userId: 'u1',
        userName: 'alice',
      }),
    ).resolves.toMatchObject({ credentialId: 'cred-1' });
    // second use → challenge gone
    await expect(
      svc.registrationVerify({
        response: {} as never,
        expectedChallenge: challenge,
        userId: 'u1',
        userName: 'alice',
      }),
    ).rejects.toBeInstanceOf(PasskeyError);
  });

  it('rejects unknown challenge', async () => {
    await expect(
      svc.registrationVerify({
        response: {} as never,
        expectedChallenge: 'nope',
        userId: 'u1',
        userName: 'alice',
      }),
    ).rejects.toMatchObject({ code: 'CHALLENGE_MISSING' });
  });

  it('login options are scoped to registered credentials', async () => {
    // simulate the options step (stores challenge) → then verify
    await kv.set('werone:passkey:chal:c1', 'u1', 300);
    await svc.registrationVerify({ response: {} as never, expectedChallenge: 'c1', userId: 'u1', userName: 'alice' });
    const opts = (await svc.loginOptions({ userId: 'u1' })) as { allowCredentials: Array<{ id: string }> };
    expect(opts.allowCredentials).toHaveLength(1);
    expect(opts.allowCredentials[0]!.id).toBe('cred-1');
  });

  it('login verify bumps counter and returns user', async () => {
    await kv.set('werone:passkey:chal:chalA', 'u1', 300);
    await svc.registrationVerify({ response: {} as never, expectedChallenge: 'chalA', userId: 'u1', userName: 'alice' });
    await kv.set('werone:passkey:chal:chalB', 'u1', 300);
    const { userId } = await svc.loginVerify({
      response: { id: 'cred-1' } as never,
      expectedChallenge: 'chalB',
    });
    expect(userId).toBe('u1');
    const creds = await svc.listCredentials('u1');
    expect(creds[0]!.counter).toBe(6); // 5 → 6
  });

  it('login rejects unknown credential', async () => {
    await kv.set('werone:passkey:chal:x', 'u1', 300);
    await expect(
      svc.loginVerify({ response: { id: 'ghost' } as never, expectedChallenge: 'x' }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_CREDENTIAL' });
  });

  it('deleteCredential removes credential + index', async () => {
    await kv.set('werone:passkey:chal:c1', 'u1', 300);
    await svc.registrationVerify({ response: {} as never, expectedChallenge: 'c1', userId: 'u1', userName: 'alice' });
    expect(await svc.deleteCredential('cred-1')).toBe(true);
    expect(await svc.listCredentials('u1')).toHaveLength(0);
    expect(await svc.deleteCredential('cred-1')).toBe(false);
  });
});
