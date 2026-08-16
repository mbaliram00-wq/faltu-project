/**
 * Authorization lite (ADR-026): static role×resource matrix.
 * The ABAC/ReBAC engine was cut — monolith policy.ts only needs staticDecision.
 */

export type Resource = string;
export type Action = string;
export type Role = string;

export interface Decision {
  allowed: boolean;
  ruleId?: string;
  reason: string;
}

/** Static role matrix — single-role policies. */
export function staticDecision(role: Role, resource: Resource, action: Action, roles: Role[]): Decision {
  return roles.includes(role)
    ? { allowed: true, reason: 'static role matrix allows' }
    : { allowed: false, reason: 'role not in matrix' };
}