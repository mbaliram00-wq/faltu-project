import { describe, it, expect, vi } from 'vitest';
import { policyEnforcer } from './policy.js';
vi.mock('@faltu/modules/policy', () => ({
    staticDecision: (role, resource, action, roles) => ({
        allowed: roles.includes(role),
    }),
}));
describe('policyEnforcer', () => {
    it('allows every matrix role for order read/update', () => {
        for (const role of ['buyer', 'rider', 'picker', 'packer', 'store', 'ops', 'manager', 'admin', 'support']) {
            expect(policyEnforcer({ role, sub: 'u' })('order', 'read')).toBe(true);
            expect(policyEnforcer({ role, sub: 'u' })('order', 'update')).toBe(true);
        }
    });
    it('denies roles outside the matrix and unknown actions', () => {
        expect(policyEnforcer({ role: 'guest', sub: 'u' })('order', 'read')).toBe(false);
        expect(policyEnforcer({ role: 'admin', sub: 'u' })('order', 'delete')).toBe(false);
        expect(policyEnforcer({ role: 'admin', sub: 'u' })('payout', 'read')).toBe(false);
    });
});
//# sourceMappingURL=policy.test.js.map