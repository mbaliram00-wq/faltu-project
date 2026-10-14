export type PolicyEnforcer = (resource: string, action: string) => boolean;

const ORDER_MATRIX: string[] = [
  'buyer', 'rider', 'picker', 'packer', 'store', 'ops', 'manager', 'admin',
  'supplier', 'kitchen', 'pharmacy', 'pharmacist', 'finance', 'support', 'partner',
];

const MATRIX: Record<string, Record<string, string[]>> = {
  order: { read: ORDER_MATRIX, update: ORDER_MATRIX },
};

// ponytail: inlined from @faltu/modules/policy — one-liner doesn't need a package
export function policyEnforcer(actor: { role: string; sub: string }): PolicyEnforcer {
  return (resource, action) => {
    const roles = MATRIX[resource]?.[action];
    return roles?.includes(actor.role) ?? false;
  };
}
