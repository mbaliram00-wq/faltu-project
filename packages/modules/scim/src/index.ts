/**
 * SCIM 2.0 Enterprise Provisioning (Roadmap Phase 3.5, ADR-028):
 * RFC 7643/7644 `/Users` `/Groups` `/Schemas` for Okta/Entra ID/Google.
 * Inbound IdP provisioning: create/update/deactivate + group membership sync.
 * Provisioning state in a string KV (Redis in prod, memory in tests) — no
 * schema migration; internal user mapping via `onProvisioned` callback.
 */

export interface ScimEmail { value: string; primary?: boolean; type?: string }

export interface ScimMeta {
  resourceType: 'User' | 'Group';
  created: string;
  lastModified: string;
  version: string;
}

export interface ScimUserRecord {
  id: string;
  externalId?: string;
  userName: string;
  displayName?: string;
  emails: ScimEmail[];
  active: boolean;
  groups: { value: string; display?: string }[];
  internalUserId?: string;
  meta: ScimMeta;
}

export interface ScimGroupRecord {
  id: string;
  displayName: string;
  members: { value: string; display?: string }[];
  meta: ScimMeta;
}

export interface ScimListResponse {
  schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'];
  totalResults: number;
  Resources: unknown[];
  startIndex: number;
  itemsPerPage: number;
}

export interface ScimKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export interface ScimProvisionDeps {
  /** wire to internal user create — returns internal user id (audit too) */
  onProvisioned: (record: ScimUserRecord) => Promise<{ userId: string }>;
  /** deprovisioning: suspend + revoke all sessions within 5 min */
  onDeactivate?: (record: ScimUserRecord) => Promise<void>;
  onDeleted?: (record: ScimUserRecord) => Promise<void>;
}

const USER_KEY = (id: string) => `werone:scim:user:${id}`;
const GROUP_KEY = (id: string) => `werone:scim:group:${id}`;
const USER_IDS = 'werone:scim:userids';
const GROUP_IDS = 'werone:scim:groupids';
const EXT_IDX = (externalId: string) => `werone:scim:ext:${externalId}`;
const UN_IDX = (userName: string) => `werone:scim:un:${userName.toLowerCase()}`;

export const CORE_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const CORE_GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const CORE_EXT_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0';

export class ScimProvisioning {
  private readonly kv: ScimKv;
  private readonly deps: ScimProvisionDeps;

  constructor(kv: ScimKv, deps: ScimProvisionDeps) {
    this.kv = kv;
    this.deps = deps;
  }

  // ---------- Users ----------

  async createUser(input: {
    externalId?: string;
    userName: string;
    displayName?: string;
    emails?: ScimEmail[];
  }): Promise<ScimUserRecord> {
    const userName = input.userName.toLowerCase();
    const existing = await this._userIdByUserName(userName);
    if (existing) {
      throw scimError('urn:ietf:params:scim:api:messages:2.0:Error', 409, `User ${userName} already exists`);
    }
    const now = new Date().toISOString();
    const record: ScimUserRecord = {
      id: crypto.randomUUID(),
      externalId: input.externalId,
      userName,
      displayName: input.displayName,
      emails: input.emails ?? [],
      active: true,
      groups: [],
      meta: { resourceType: 'User', created: now, lastModified: now, version: 'W/"1"' },
    };
    if (input.externalId) {
      const byExt = await this.kv.get(EXT_IDX(input.externalId));
      if (byExt) {
        throw scimError('urn:ietf:params:scim:api:messages:2.0:Error', 409, `externalId ${input.externalId} already exists`);
      }
    }
    const { userId } = await this.deps.onProvisioned(record);
    record.internalUserId = userId;
    await this._writeUser(record);
    return record;
  }

  async getUser(id: string): Promise<ScimUserRecord | null> {
    return this._getUser(id);
  }

  async getUserByUserName(userName: string): Promise<ScimUserRecord | null> {
    const id = await this._userIdByUserName(userName);
    if (!id) return null;
    return this._getUser(id);
  }

  /** SCIM filter (subset): `userName eq "x"`, `externalId eq "y"`, `active eq true|false`. */
  async listUsers(filter?: string): Promise<ScimUserRecord[]> {
    const ids = await this._idList(USER_IDS);
    const out: ScimUserRecord[] = [];
    for (const id of ids) {
      const u = await this._getUser(id);
      if (!u) continue;
      if (filter) {
        const [attr, , value] = filter.split(' ');
        const raw = value?.replaceAll('"', '');
        if (attr === 'userName' && u.userName !== raw) continue;
        if (attr === 'externalId' && u.externalId !== raw) continue;
        if (attr === 'active' && String(u.active) !== raw) continue;
      }
      out.push(u);
    }
    return out;
  }

  /** PATCH operations subset: `replace active/userName/displayName/emails/externalId`. */
  async patchUser(
    id: string,
    operations: { op: 'replace' | 'add' | 'remove'; path?: string; value?: unknown }[],
  ): Promise<ScimUserRecord> {
    const u = await this._getUser(id);
    if (!u) throw scimError('urn:ietf:params:scim:api:messages:2.0:Error', 404, `User ${id} not found`);
    const wasActive = u.active;
    for (const op of operations) {
      if (op.op !== 'replace') continue;
      const path = op.path ?? '';
      if (path === 'active') {
        u.active = Boolean(op.value);
      } else if (path === 'userName') {
        u.userName = String(op.value).toLowerCase();
      } else if (path === 'displayName') {
        u.displayName = String(op.value);
      } else if (path === 'emails') {
        u.emails = op.value as ScimEmail[];
      } else if (path === 'externalId') {
        u.externalId = String(op.value);
      }
    }
    u.meta.lastModified = new Date().toISOString();
    u.meta.version = `W/"${Date.now()}"`;
    await this._writeUser(u);
    if (wasActive && !u.active) {
      await this.deps.onDeactivate?.(u);
    }
    return u;
  }

  async deleteUser(id: string): Promise<boolean> {
    const u = await this._getUser(id);
    if (!u) return false;
    await this._removeUser(u);
    await this.deps.onDeleted?.(u);
    return true;
  }

  // ---------- Groups ----------

  async createGroup(input: { displayName: string; members?: { value: string; display?: string }[] }): Promise<ScimGroupRecord> {
    const now = new Date().toISOString();
    const group: ScimGroupRecord = {
      id: crypto.randomUUID(),
      displayName: input.displayName,
      members: input.members ?? [],
      meta: { resourceType: 'Group', created: now, lastModified: now, version: 'W/"1"' },
    };
    await this._writeGroup(group);
    // reflect membership on users (user-side group list for read APIs)
    for (const m of group.members) {
      const u = await this._getUser(m.value);
      if (u && !u.groups.some((g) => g.value === group.id)) {
        u.groups.push({ value: group.id, display: group.displayName });
        u.meta.lastModified = new Date().toISOString();
        await this._writeUser(u);
      }
    }
    return group;
  }

  async getGroup(id: string): Promise<ScimGroupRecord | null> {
    const raw = await this.kv.get(GROUP_KEY(id));
    return raw ? (JSON.parse(raw) as ScimGroupRecord) : null;
  }

  async listGroups(): Promise<ScimGroupRecord[]> {
    const ids = await this._idList(GROUP_IDS);
    const out: ScimGroupRecord[] = [];
    for (const id of ids) {
      const g = await this.getGroup(id);
      if (g) out.push(g);
    }
    return out;
  }

  async patchGroup(
    id: string,
    operations: { op: 'add' | 'remove' | 'replace'; path?: string; value?: unknown }[],
  ): Promise<ScimGroupRecord> {
    const g = await this.getGroup(id);
    if (!g) throw scimError('urn:ietf:params:scim:api:messages:2.0:Error', 404, `Group ${id} not found`);
    for (const op of operations) {
      const path = op.path ?? '';
      if (op.op === 'replace' && path === 'displayName') {
        g.displayName = String(op.value);
      } else if (op.op === 'add' && (path === 'members' || path === '')) {
        const incoming = Array.isArray(op.value)
          ? (op.value as { value: string; display?: string }[])
          : [op.value as { value: string; display?: string }];
        for (const m of incoming) {
          if (!g.members.some((x) => x.value === m.value)) {
            g.members.push({ value: m.value, display: m.display });
          }
        }
      } else if (op.op === 'remove' && path.startsWith('members')) {
        const match = path.match(/members\[value eq "([^"]+)"\]/);
        if (match) {
          g.members = g.members.filter((m) => m.value !== match[1]);
        } else if (path === 'members') {
          g.members = [];
        }
      }
    }
    g.meta.lastModified = new Date().toISOString();
    g.meta.version = `W/"${Date.now()}"`;
    await this._writeGroup(g);
    return g;
  }

  async deleteGroup(id: string): Promise<boolean> {
    const g = await this.getGroup(id);
    if (!g) return false;
    await this.kv.del(GROUP_KEY(id));
    await this._indexRemove(GROUP_IDS, id);
    return true;
  }

  // ---------- internals ----------

  private async _getUser(id: string): Promise<ScimUserRecord | null> {
    const raw = await this.kv.get(USER_KEY(id));
    return raw ? (JSON.parse(raw) as ScimUserRecord) : null;
  }

  private async _userIdByUserName(userName: string): Promise<string | null> {
    return this.kv.get(UN_IDX(userName.toLowerCase()));
  }

  private async _writeUser(u: ScimUserRecord): Promise<void> {
    await this.kv.set(USER_KEY(u.id), JSON.stringify(u));
    await this.kv.set(UN_IDX(u.userName), u.id);
    if (u.externalId) await this.kv.set(EXT_IDX(u.externalId), u.id);
    await this._indexAdd(USER_IDS, u.id);
  }

  private async _removeUser(u: ScimUserRecord): Promise<void> {
    await this.kv.del(USER_KEY(u.id));
    await this.kv.del(UN_IDX(u.userName));
    if (u.externalId) await this.kv.del(EXT_IDX(u.externalId));
    await this._indexRemove(USER_IDS, u.id);
  }

  private async _writeGroup(g: ScimGroupRecord): Promise<void> {
    await this.kv.set(GROUP_KEY(g.id), JSON.stringify(g));
    await this._indexAdd(GROUP_IDS, g.id);
  }

  // ponytail: master lists are JSON arrays in one key — fine for enterprise
  // employee counts; swap to Redis SET/SMEMBERS past 5 digits.
  private async _idList(key: string): Promise<string[]> {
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
    const ids = await this._idList(key);
    if (!ids.includes(id)) {
      ids.push(id);
      await this.kv.set(key, JSON.stringify(ids));
    }
  }

  private async _indexRemove(key: string, id: string): Promise<void> {
    const ids = await this._idList(key);
    const next = ids.filter((x) => x !== id);
    if (next.length === 0) {
      await this.kv.del(key);
    } else if (next.length !== ids.length) {
      await this.kv.set(key, JSON.stringify(next));
    }
  }
}

export class ScimError extends Error {
  readonly status: number;
  readonly scimType: string;
  constructor(status: number, scimType: string, message: string) {
    super(message);
    this.name = 'ScimError';
    this.status = status;
    this.scimType = scimType;
  }
}

function scimError(scimType: string, status: number, message: string): ScimError {
  return new ScimError(status, scimType, message);
}

/** In-memory KV for tests/dev (monolith wires Redis). */
export function memScimKv(): ScimKv {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
    async del(key) {
      store.delete(key);
    },
  };
}

export { scimRoutes, type ScimRouteDeps } from './routes.js';
