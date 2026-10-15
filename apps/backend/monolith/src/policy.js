const ORDER_MATRIX = [
    'buyer', 'rider', 'picker', 'packer', 'store', 'ops', 'manager', 'admin',
    'supplier', 'kitchen', 'pharmacy', 'pharmacist', 'finance', 'support', 'partner',
];
const MATRIX = {
    order: { read: ORDER_MATRIX, update: ORDER_MATRIX },
};
// ponytail: inlined from @faltu/modules/policy — one-liner doesn't need a package
export function policyEnforcer(actor) {
    return (resource, action) => {
        const roles = MATRIX[resource]?.[action];
        return roles?.includes(actor.role) ?? false;
    };
}
//# sourceMappingURL=policy.js.map