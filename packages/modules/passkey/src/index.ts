/**
 * Passkey-First Authentication (Roadmap Phase 3.5, ADR-023): WebAuthn
 * registration + login ceremonies over `@simplewebauthn/server`. Challenges
 * in a KV (Redis in prod, memory in tests) with short TTL; credentials stored
 * per user. On successful verify, caller issues a session-bound token.
 */

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';

type WebAuthnTransport = 'usb' | 'nfc' | 'ble' | 'internal' | 'hybrid';

export interface PasskeyKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface PasskeyCredential {
  credentialId: string;
  userId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports?: string[];
  createdAt: string;
}

export interface PasskeyConfig {
  rpId: string; // e.g. faltu.app
  rpName: string; // e.g. WerOne
  origin: string; // e.g. https://app.faltu.app
  /** registration only — never changes; challenge lifetime */
  challengeTtlSec?: number;
  /** resident (discoverable) keys → passkey login without userId */
  requireResidentKey?: boolean;
}

const CHAL_TTL = 5 * 60; // 5min
const CRED_KEY = (id: string) => `werone:passkey:cred:${id}`;
const USER_IDX = (userId: string) => `werone:passkey:idx:${userId}`;

export class PasskeyService {
  private readonly kv: PasskeyKv;
  private readonly config: PasskeyConfig;

  constructor(kv: PasskeyKv, config: PasskeyConfig) {
    this.kv = kv;
    this.config = config;
  }

  /** Step 1 of registration: options + stored challenge (one-shot). */
  async registrationOptions(input: { userId: string; userName: string }): Promise<Record<string, unknown>> {
    const challenge = this._randomChallenge();
    const options = await generateRegistrationOptions({
      rpName: this.config.rpName,
      rpID: this.config.rpId,
      userName: input.userName,
      userID: new TextEncoder().encode(input.userId),
      challenge,
      attestationType: 'none',
      timeout: 60_000,
      ...(this.config.requireResidentKey
        ? {
            authenticatorSelection: {
              residentKey: 'required',
              userVerification: 'preferred',
            },
          }
        : {}),
    });
    const existing = await this._credentialsForUser(input.userId);
    options.excludeCredentials = existing.map((c) => ({
      id: c.credentialId,
      transports: c.transports as WebAuthnTransport[],
      type: 'public-key',
    }));
    await this._storeChallenge(challenge, input.userId);
    return options as unknown as Record<string, unknown>;
  }

  /** Step 2 of registration: attestation → credential record. */
  async registrationVerify(input: {
    response: RegistrationResponseJSON;
    expectedChallenge: string;
    userId: string;
    userName: string;
  }): Promise<{ credentialId: string; credential: PasskeyCredential }> {
    const meta = await this._takeChallenge(input.expectedChallenge);
    if (!meta) {
      throw passkeyError('CHALLENGE_MISSING', 'challenge expired or already used');
    }
    const verification = await verifyRegistrationResponse({
      response: input.response,
      expectedChallenge: input.expectedChallenge,
      expectedOrigin: this.config.origin,
      expectedRPID: this.config.rpId,
    });
    if (!verification.verified || !verification.registrationInfo) {
      throw passkeyError('NOT_VERIFIED', 'registration assertion failed');
    }
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    void credentialDeviceType;
    void credentialBackedUp;
    const record: PasskeyCredential = {
      credentialId: credential.id,
      userId: input.userId,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: (input.response as { response?: { transports?: string[] } }).response?.transports,
      createdAt: new Date().toISOString(),
    };
    await this._storeCredential(record);
    return { credentialId: credential.id, credential: record };
  }

  /** Step 1 of login: options (scoped when user known) + stored challenge. */
  async loginOptions(input: { userId?: string }): Promise<Record<string, unknown>> {
    const challenge = this._randomChallenge();
    const allowCredentials = input.userId
      ? (await this._credentialsForUser(input.userId)).map((c) => ({
          id: c.credentialId,
          transports: c.transports as WebAuthnTransport[],
          type: 'public-key' as const,
        }))
      : [];
    const options = await generateAuthenticationOptions({
      rpID: this.config.rpId,
      challenge,
      timeout: 60_000,
      userVerification: 'preferred',
      allowCredentials,
    });
    await this._storeChallenge(challenge, input.userId ?? '');
    return options as unknown as Record<string, unknown>;
  }

  /** Step 2 of login: assertion → verified credential + user. */
  async loginVerify(input: { response: AuthenticationResponseJSON; expectedChallenge: string }): Promise<{
    userId: string;
    credentialId: string;
  }> {
    const meta = await this._takeChallenge(input.expectedChallenge);
    if (!meta) {
      throw passkeyError('CHALLENGE_MISSING', 'challenge expired or already used');
    }
    const credential = await this._credential(input.response.id);
    if (!credential) {
      throw passkeyError('UNKNOWN_CREDENTIAL', 'credential not registered');
    }
    const verification = await verifyAuthenticationResponse({
      response: input.response,
      expectedChallenge: input.expectedChallenge,
      expectedOrigin: this.config.origin,
      expectedRPID: this.config.rpId,
      credential: {
        id: credential.credentialId,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports as WebAuthnTransport[],
      },
    });
    if (!verification.verified) {
      throw passkeyError('NOT_VERIFIED', 'authentication assertion failed');
    }
    if (verification.authenticationInfo.newCounter !== credential.counter) {
      credential.counter = verification.authenticationInfo.newCounter;
      await this._storeCredential(credential);
    }
    return { userId: credential.userId, credentialId: credential.credentialId };
  }

  /** Credentials for Security Center / account management. */
  async listCredentials(userId: string): Promise<PasskeyCredential[]> {
    return this._credentialsForUser(userId);
  }

  async deleteCredential(credentialId: string): Promise<boolean> {
    const raw = await this.kv.get(CRED_KEY(credentialId));
    if (!raw) return false;
    const cred = JSON.parse(raw) as PasskeyCredential;
    await this.kv.del(CRED_KEY(credentialId));
    await this._indexRemove(cred.userId, credentialId);
    return true;
  }

  // ---------- internals ----------

  private _randomChallenge(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  private async _storeChallenge(challenge: string, userId: string): Promise<void> {
    await this.kv.set(`werone:passkey:chal:${challenge}`, userId, this.config.challengeTtlSec ?? CHAL_TTL);
  }

  /** One-shot challenge: read + delete atomically-enough (KV del after read). */
  private async _takeChallenge(challenge: string): Promise<string | null> {
    const key = `werone:passkey:chal:${challenge}`;
    const userId = await this.kv.get(key);
    if (!userId) return null;
    await this.kv.del(key);
    return userId;
  }

  private async _storeCredential(cred: PasskeyCredential): Promise<void> {
    await this.kv.set(CRED_KEY(cred.credentialId), JSON.stringify(cred), 0);
    await this._indexAdd(cred.userId, cred.credentialId);
  }

  private async _credential(credentialId: string): Promise<PasskeyCredential | null> {
    const raw = await this.kv.get(CRED_KEY(credentialId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as PasskeyCredential;
      parsed.publicKey = new Uint8Array(Object.values(parsed.publicKey) as number[]);
      return parsed;
    } catch {
      return null;
    }
  }

  private async _credentialsForUser(userId: string): Promise<PasskeyCredential[]> {
    const raw = await this.kv.get(USER_IDX(userId));
    if (!raw) return [];
    const ids = (JSON.parse(raw) as string[]) ?? [];
    const out: PasskeyCredential[] = [];
    for (const id of ids) {
      const c = await this._credential(id);
      if (c) out.push(c);
    }
    return out;
  }

  private async _indexAdd(userId: string, credentialId: string): Promise<void> {
    const raw = await this.kv.get(USER_IDX(userId));
    const ids = raw ? ((JSON.parse(raw) as string[]) ?? []) : [];
    if (!ids.includes(credentialId)) {
      ids.push(credentialId);
      await this.kv.set(USER_IDX(userId), JSON.stringify(ids), 0);
    }
  }

  private async _indexRemove(userId: string, credentialId: string): Promise<void> {
    const raw = await this.kv.get(USER_IDX(userId));
    if (!raw) return;
    const next = ((JSON.parse(raw) as string[]) ?? []).filter((id) => id !== credentialId);
    if (next.length === 0) {
      await this.kv.del(USER_IDX(userId));
    } else {
      await this.kv.set(USER_IDX(userId), JSON.stringify(next), 0);
    }
  }
}

export type { RegistrationResponseJSON, AuthenticationResponseJSON } from '@simplewebauthn/server';
export { passkeyRoutes } from './routes.js';
export type { PasskeyRouteDeps } from './routes.js';

export class PasskeyError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'PasskeyError';
    this.code = code;
  }
}

function passkeyError(code: string, message: string): PasskeyError {
  return new PasskeyError(code, message);
}

/** In-memory KV for tests/dev. */
export function memPasskeyKv(): PasskeyKv {
  const store = new Map<string, { value: string; ttlSec: number; at: number }>();
  return {
    async get(key) {
      const e = store.get(key);
      if (!e) return null;
      if (e.ttlSec > 0 && Date.now() - e.at > e.ttlSec * 1000) {
        store.delete(key);
        return null;
      }
      return e.value;
    },
    async set(key, value, ttlSec) {
      store.set(key, { value, ttlSec, at: Date.now() });
    },
    async del(key) {
      store.delete(key);
    },
  };
}
