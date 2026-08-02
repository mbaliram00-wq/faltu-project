/**
 * Session Manager (Roadmap Phase 3.5, ADR-027): server-side session lifecycle.
 * 24h absolute lifetime, 30min idle timeout (sliding), device binding,
 * token family revocation. Pure TS over a string KV (Redis in prod; memory
 * in tests). One session per device (mobile + web can coexist).
 */

export type SessionDevice = 'web' | 'mobile' | 'admin' | 'partner' | 'supplier';

export type SessionRecord = {
  sessionId: string;
  userId: string;
  role: string;
  deviceType: SessionDevice;
  deviceId: string;
  familyId: string;
  createdAt: string;
  lastActiveAt: string;
  /** Absolute expiry — never extended by refresh. */
  expiresAt: string;
  revoked: boolean;
  ip?: string;
  userAgent?: string;
};

export type SessionKv = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
};

export const SESSION_ABSOLUTE_TTL_SEC = 86_400; // 24h
export const SESSION_IDLE_TTL_SEC = 1_800; // 30min

const SESSION_KEY = (id: string) => `werone:session:${id}`;
const USER_INDEX = (userId: string) => `werone:session:idx:${userId}`;
const FAMILY_INDEX = (familyId: string) => `werone:session:family:${familyId}`;
const DEVICE_INDEX = (userId: string, deviceType: SessionDevice) =>
  `werone:session:dev:${userId}:${deviceType}`;

export type CreateSessionInput = {
  userId: string;
  role: string;
  deviceType: SessionDevice;
  deviceId: string;
  ip?: string;
  userAgent?: string;
  now?: Date;
};

export class SessionManager {
  private readonly kv: SessionKv;
  private readonly absoluteTtlSec: number;
  private readonly idleTtlSec: number;

  constructor(
    kv: SessionKv,
    absoluteTtlSec = SESSION_ABSOLUTE_TTL_SEC,
    idleTtlSec = SESSION_IDLE_TTL_SEC,
  ) {
    this.kv = kv;
    this.absoluteTtlSec = absoluteTtlSec;
    this.idleTtlSec = idleTtlSec;
  }

  async create(input: CreateSessionInput): Promise<SessionRecord> {
    const now = (input.now ?? new Date()).toISOString();
    const session: SessionRecord = {
      sessionId: crypto.randomUUID(),
      userId: input.userId,
      role: input.role,
      deviceType: input.deviceType,
      deviceId: input.deviceId,
      familyId: crypto.randomUUID(),
      createdAt: now,
      lastActiveAt: now,
      expiresAt: new Date(Date.parse(now) + this.absoluteTtlSec * 1000).toISOString(),
      revoked: false,
      ip: input.ip,
      userAgent: input.userAgent,
    };
    // one session per device (same deviceType + deviceId) — revoke the old
    const existing = await this.listActive(input.userId, input.deviceType, input.deviceId);
    for (const s of existing) {
      await this._revoke(s);
    }
    await this._write(session);
    return session;
  }

  /** Validate + slide idle clock on active use. Returns null when expired/revoked. */
  async validate(sessionId: string, now?: Date): Promise<SessionRecord | null> {
    const session = await this._read(sessionId);
    if (!session) return null;
    const t = now ?? new Date();
    const last = Date.parse(session.lastActiveAt);
    if (session.revoked || t.getTime() > Date.parse(session.expiresAt)) {
      await this._revoke(session);
      return null;
    }
    if (t.getTime() - last > this.idleTtlSec * 1000) {
      await this._revoke(session);
      return null;
    }
    if (t.getTime() - last > 0) {
      session.lastActiveAt = t.toISOString();
      await this._write(session);
    }
    return session;
  }

  /** Terminate one session (user revoke, admin force-kill, risk event). */
  async terminate(sessionId: string): Promise<boolean> {
    const session = await this._read(sessionId);
    if (!session) return false;
    await this._revoke(session);
    return true;
  }

  /** Token family revocation — kills every session sharing a familyId. */
  async terminateFamily(familyId: string): Promise<number> {
    const ids = await this._indexIds(FAMILY_INDEX(familyId));
    let killed = 0;
    for (const id of ids) {
      if (await this.terminate(id)) killed += 1;
    }
    return killed;
  }

  /** Force-kill all of a user's sessions (optionally scoped). */
  async terminateAll(
    userId: string,
    opts: { excludeSessionId?: string; deviceType?: SessionDevice; deviceId?: string } = {},
  ): Promise<number> {
    const all = await this.listActive(userId, opts.deviceType, opts.deviceId);
    let killed = 0;
    for (const s of all) {
      if (s.sessionId === opts.excludeSessionId) continue;
      await this._revoke(s);
      killed += 1;
    }
    return killed;
  }

  /** Enumerate active sessions for a user (Security Center, admin audit). */
  async listActive(
    userId: string,
    deviceType?: SessionDevice,
    deviceId?: string,
  ): Promise<SessionRecord[]> {
    const ids = await this._indexIds(USER_INDEX(userId));
    const out: SessionRecord[] = [];
    for (const id of ids) {
      const s = await this._read(id);
      if (!s) continue;
      if (deviceType && s.deviceType !== deviceType) continue;
      if (deviceId && s.deviceId !== deviceId) continue;
      out.push(s);
    }
    return out;
  }

  /** Session ids per device type (boundary enforcement input). */
  async listDevices(userId: string): Promise<Array<{ deviceType: SessionDevice; count: number }>> {
    const types: SessionDevice[] = ['web', 'mobile', 'admin', 'partner', 'supplier'];
    const out: Array<{ deviceType: SessionDevice; count: number }> = [];
    for (const deviceType of types) {
      const ids = await this._indexIds(DEVICE_INDEX(userId, deviceType));
      let count = 0;
      for (const id of ids) {
        if (await this._read(id)) count += 1;
      }
      if (count > 0) out.push({ deviceType, count });
    }
    return out;
  }

  private async _write(s: SessionRecord): Promise<void> {
    await this.kv.set(SESSION_KEY(s.sessionId), JSON.stringify(s), this.idleTtlSec);
    await this._indexAdd(USER_INDEX(s.userId), s.sessionId);
    await this._indexAdd(FAMILY_INDEX(s.familyId), s.sessionId);
    await this._indexAdd(DEVICE_INDEX(s.userId, s.deviceType), s.sessionId);
  }

  private async _revoke(s: SessionRecord): Promise<void> {
    s.revoked = true;
    await this.kv.del(SESSION_KEY(s.sessionId));
    await this._indexRemove(USER_INDEX(s.userId), s.sessionId);
    await this._indexRemove(FAMILY_INDEX(s.familyId), s.sessionId);
    await this._indexRemove(DEVICE_INDEX(s.userId, s.deviceType), s.sessionId);
  }

  private async _read(sessionId: string): Promise<SessionRecord | null> {
    const raw = await this.kv.get(SESSION_KEY(sessionId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SessionRecord;
    } catch {
      return null;
    }
  }

  // ponytail: indexes are JSON arrays in one key each — fine at this scale,
  // swap to Redis SET/SADD/SREM if session counts go 4+ digits.
  private async _indexIds(key: string): Promise<string[]> {
    const raw = await this.kv.get(key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as string[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private async _indexAdd(key: string, id: string): Promise<void> {
    const ids = await this._indexIds(key);
    if (!ids.includes(id)) {
      ids.push(id);
      await this.kv.set(key, JSON.stringify(ids), this.absoluteTtlSec);
    }
  }

  private async _indexRemove(key: string, id: string): Promise<void> {
    const ids = await this._indexIds(key);
    const next = ids.filter((x) => x !== id);
    if (next.length === 0) {
      await this.kv.del(key);
    } else if (next.length !== ids.length) {
      await this.kv.set(key, JSON.stringify(next), this.absoluteTtlSec);
    }
  }
}

/** In-memory KV for tests / dev (monolith wires Redis). */
export function memSessionKv(): SessionKv {
  const store = new Map<string, { value: string; ttlSec: number; at: number }>();
  const now = () => Date.now();
  return {
    async get(key) {
      const e = store.get(key);
      if (!e) return null;
      if (now() - e.at > e.ttlSec * 1000) {
        store.delete(key);
        return null;
      }
      return e.value;
    },
    async set(key, value, ttlSec) {
      store.set(key, { value, ttlSec, at: now() });
    },
    async del(key) {
      store.delete(key);
    },
  };
}
