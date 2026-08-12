import { staticDecision } from '@faltu/modules/policy';

export type PolicyEnforcer = (resource: string, action: string) => boolean;

/**
 * ROADMAP 150 (ADR-026): role matrix for monolith order access.
 * Permissive superset of ALLOW_ROLES (server.ts) + 'partner' (store staff in
 * canAccessOrder) — every role that passes today stays allowed. No lockouts.
 * Ownership seam: Store.partnerId vs actor.sub (ReBAC) not wired here —
 * enforce() gets no resource tuple; order ownership lives in canAccessOrder
 * (buyerId vs sub, storeId claim vs order.storeId). OPA/Cedar/OpenFGA swap
 * point: `staticDecision` call.
 */
const ORDER_MATRIX: string[] = [
  'buyer', 'rider', 'picker', 'store', 'ops', 'manager', 'admin',
  'supplier', 'kitchen', 'pharmacy', 'pharmacist', 'finance', 'support', 'partner',
];

const MATRIX: Record<string, Record<string, string[]>> = {
  order: { read: ORDER_MATRIX, update: ORDER_MATRIX },
};

export function policyEnforcer(actor: { role: string; sub: string }): PolicyEnforcer {
  return (resource, action) => {
    const roles = MATRIX[resource]?.[action];
    return roles ? staticDecision(actor.role, resource, action, roles).allowed : false;
  };
}
