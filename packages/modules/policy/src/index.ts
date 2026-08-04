/**
 * Authorization lite (Roadmap Phase 3.5, ADR-026): ABAC + ReBAC in pure TS —
 * no OPA/Cedar/OpenFGA dependency. Role×resource static matrix, attribute
 * conditions (ABAC), resource ownership + org hierarchy (ReBAC).
 * Swap seam: `Pdp` interface so OPA/OpenFGA can replace this later.
 */

export type Resource = string;
export type Action = string;
export type Role = string;

/** ABAC condition over the request context — all must pass. */
export interface Condition {
  /** attr path on context (e.g. "user.storeId") */
  attr: string;
  op: 'eq' | 'neq' | 'in' | 'lt' | 'lte' | 'gt' | 'gte' | 'same-store' | 'same-org';
  value?: unknown;
}

export interface PolicyRule {
  id: string;
  resource: Resource;
  action: Action;
  roles?: Role[];
  /** ABAC conditions (AND'd); empty = unconditional allow */
  conditions?: Condition[];
  /** ReBAC: allow when subject owns the resource (or org ancestor) */
  requireOwnership?: boolean;
  effect?: 'allow' | 'deny';
}

export interface PolicyContext {
  user: Record<string, unknown>;
  resource?: Record<string, unknown>;
  /** ownable relations: resourceId → ownerId (ReBAC ownership graph) */
  owners?: Record<string, string>;
  /** org tree: memberId → orgId chain, ancestor check via orgParent */
  orgParents?: Record<string, string | undefined>;
}

export interface Decision {
  allowed: boolean;
  ruleId?: string;
  reason: string;
}

/** PDP seam — OPA/Cedar can implement this later without touching callers. */
export interface Pdp {
  authorize(input: { role: Role; resource: Resource; action: Action; context: PolicyContext }): Promise<Decision>;
}

/** Ordered rules — first match wins (deny rules can override allow). */
export class PolicyEngine implements Pdp {
  private readonly rules: PolicyRule[];

  constructor(rules: PolicyRule[]) {
    this.rules = rules;
  }

  async authorize(input: {
    role: Role;
    resource: Resource;
    action: Action;
    context: PolicyContext;
  }): Promise<Decision> {
    for (const rule of this.rules) {
      if (rule.resource !== input.resource || rule.action !== input.action) continue;
      if (rule.roles && !rule.roles.includes(input.role)) continue;
      if (rule.conditions && !this._matchConditions(rule.conditions, input.context)) continue;
      if (rule.requireOwnership && !this._hasOwnership(input.context)) {
        continue; // not owner → fall through to next rule (e.g. deny-by-default)
      }
      const effect = rule.effect ?? 'allow';
      return effect === 'allow'
        ? { allowed: true, ruleId: rule.id, reason: `rule ${rule.id} allows` }
        : { allowed: false, ruleId: rule.id, reason: `rule ${rule.id} denies` };
    }
    return { allowed: false, reason: 'no matching rule' };
  }

  private _matchConditions(conditions: Condition[], ctx: PolicyContext): boolean {
    return conditions.every((c) => this._matchCondition(c, ctx));
  }

  private _matchCondition(c: Condition, ctx: PolicyContext): boolean {
    const get = (path: string): unknown => {
      const [section, key] = path.split('.') as [string, string];
      const obj = section === 'resource' ? ctx.resource : ctx.user;
      return obj?.[key];
    };
    if (c.op === 'same-store') {
      return get('user.storeId') !== undefined && get('user.storeId') === get('resource.storeId');
    }
    if (c.op === 'same-org') {
      const uo = ctx.orgParents?.[String(get('user.orgId') ?? get('user.id'))];
      const ro = ctx.orgParents?.[String(get('resource.orgId') ?? get('resource.ownerId'))];
      return uo !== undefined && uo === ro;
    }
    const actual = get(c.attr);
    switch (c.op) {
      case 'eq':
        return actual === c.value;
      case 'neq':
        return actual !== c.value;
      case 'in':
        return Array.isArray(c.value) && c.value.includes(actual);
      case 'lt':
        return typeof actual === 'number' && typeof c.value === 'number' && actual < c.value;
      case 'lte':
        return typeof actual === 'number' && typeof c.value === 'number' && actual <= c.value;
      case 'gt':
        return typeof actual === 'number' && typeof c.value === 'number' && actual > c.value;
      case 'gte':
        return typeof actual === 'number' && typeof c.value === 'number' && actual >= c.value;
      default:
        return false;
    }
  }

  private _hasOwnership(ctx: PolicyContext): boolean {
    const userId = ctx.user['id'];
    const resourceId = ctx.resource?.['id'];
    if (userId && resourceId) {
      if (ctx.owners?.[String(resourceId)] === String(userId)) return true;
    }
    // org ancestor chain: resource owner's org equals user's org (or ancestor)
    const ownerId = ctx.owners ? Object.entries(ctx.owners).find(([res]) => res === String(resourceId))?.[1] : undefined;
    if (ownerId && ctx.orgParents) {
      const ownerOrg = ctx.orgParents[ownerId];
      let org = ctx.orgParents[String(userId)];
      while (org) {
        if (org === ownerOrg) return true;
        org = ctx.orgParents[org];
      }
    }
    return false;
  }
}

/** Convenience: static role matrix built from rules (single-role policies). */
export function staticDecision(role: Role, resource: Resource, action: Action, roles: Role[]): Decision {
  return roles.includes(role)
    ? { allowed: true, reason: 'static role matrix allows' }
    : { allowed: false, reason: 'role not in matrix' };
}

/** In-memory ownership map helper for ReBAC tests/composition. */
export function ownershipMap(entries: [string, string][]): Record<string, string> {
  return Object.fromEntries(entries);
}
