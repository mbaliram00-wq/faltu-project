import { describe, expect, it } from 'vitest';
import { stepperState } from './cart-stepper.js';
describe('stepperState', () => {
    it('add mode when cartQty 0', () => {
        const s = stepperState({}, 0);
        expect(s.mode).toBe('add');
        expect(s.qty).toBe(0);
        expect(s.canDec).toBe(false);
        expect(s.canInc).toBe(true);
        expect(s.caption).toBe('');
    });
    it('stepper mode when cartQty > 0', () => {
        const s = stepperState({}, 2);
        expect(s.mode).toBe('stepper');
        expect(s.qty).toBe(2);
        expect(s.canDec).toBe(true);
    });
    it('caps qty at MAX_QTY=99', () => {
        const s = stepperState({}, 200);
        expect(s.qty).toBe(99);
        expect(s.canDec).toBe(true);
        expect(s.canInc).toBe(false);
    });
    it('clamps negative qty to 0 add mode', () => {
        const s = stepperState({}, -5);
        expect(s.mode).toBe('add');
        expect(s.qty).toBe(0);
    });
    it('stockCapped = only N left', () => {
        const s = stepperState({ available: 3 }, 3);
        expect(s.canInc).toBe(false);
        expect(s.caption).toBe('Only 3 left');
    });
    it('stockCapped when qty >= available', () => {
        const s = stepperState({ available: 5 }, 6);
        expect(s.canInc).toBe(false);
        expect(s.caption).toBe('Only 5 left');
    });
    it('null available means no stock cap', () => {
        const s = stepperState({ available: null }, 50);
        expect(s.canInc).toBe(true);
        expect(s.caption).toBe('');
    });
    it('undefined available means no stock cap', () => {
        const s = stepperState({ available: undefined }, 50);
        expect(s.canInc).toBe(true);
    });
    it('Infinity available means no stock cap', () => {
        const s = stepperState({ available: Infinity }, 50);
        expect(s.canInc).toBe(true);
    });
    it('available=0 is oos treated as stockCapped', () => {
        const s = stepperState({ available: 0 }, 1);
        expect(s.canInc).toBe(false);
        expect(s.caption).toBe('Out of stock');
    });
});
//# sourceMappingURL=cart-stepper.test.js.map