/**
 * S1.4 — cart add micro-interaction, per UI_UX_SYSTEM.md §Micro-interaction
 * catalog: "Item added to cart" = row highlight pulse 200ms + Impact(light)
 * haptic + Primary #34D399. Reduced motion collapses to a static state.
 */
import { DURATION } from './design-tokens.js';
/** ponytail: animation emerald is intentionally distinct from COLOR.success */
const CART_ADD_COLOR = '#34D399';
const CART_ADD_DURATION_MS = DURATION.base;
export function cartAddFeedback(opts = {}) {
    return {
        color: CART_ADD_COLOR,
        durationMs: CART_ADD_DURATION_MS,
        animationClass: opts.reducedMotion ? '' : 'w-cart-add-pulse',
        haptic: 'impact-light',
    };
}
//# sourceMappingURL=cart-micro.js.map