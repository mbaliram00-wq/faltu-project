/** Demo store from seed-ids */
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
/** Built-in cities — code defaults; Redis may override per slug. */
export const DEFAULT_CITIES = [
    {
        slug: 'gurgaon',
        name: 'Gurgaon',
        defaultStoreId: DEMO_STORE,
        deliveryFeePaisa: 2_900,
        freeDeliveryAbovePaisa: 19_900,
        slaMinutes: 10,
        openLocal: '07:00',
        closeLocal: '23:30',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        // Demo dark store ~ Sector 29
        lat: 28.4595,
        lng: 77.0266,
        radiusKm: 3,
    },
    {
        slug: 'bangalore',
        name: 'Bengaluru',
        defaultStoreId: null,
        deliveryFeePaisa: 3_500,
        freeDeliveryAbovePaisa: 24_900,
        slaMinutes: 12,
        openLocal: '07:00',
        closeLocal: '23:00',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        lat: 12.9716,
        lng: 77.5946,
        radiusKm: 3,
    },
];
/**
 * Built-in feature flags — code defaults; Redis `faltu:flags` may overlay.
 * Stage 5 lite: boolean + killSwitch only (no % rollout / targeting yet).
 */
export const DEFAULT_FLAGS = [
    {
        key: 'reorder',
        description: 'Buyer cart reorder from past order',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'add_items_after_checkout',
        description: '5-minute add-items window after payment confirmed',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'auto_dispatch',
        description: 'FIFO + least-load auto-assign for PACKED orders',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'typesense_search',
        description: 'Prefer Typesense when TYPESENSE_URL is set',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'city_delivery_fees',
        description: 'Apply multi-city delivery fee on cart checkout',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'buyer_returns',
        description: 'Post-delivery buyer return requests (24h window)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'serviceability_enforcement',
        description: 'Block cart checkout when city closed or pin out of range',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'require_pin',
        description: 'Require lat/lng at checkout (SERVICEABILITY.md) — no city-anchor fallback',
        enabled: false,
        killSwitch: false,
    },
    {
        key: 'auto_refund_on_return',
        description: 'Ledger-refund payment when post-delivery return is completed',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'auto_refund_on_cancel',
        description: 'Ledger-refund payment when pre-delivery order is cancelled',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'auto_settle_on_refund',
        description: 'Advance order to SETTLED after ledger refund (return or cancel)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'tips_enabled',
        description: 'Allow tipPaisa on cart checkout (Stage 14)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'promos_enabled',
        description: 'Allow promoCode on cart checkout (Stage 15)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'cart_stock_check',
        description: 'Block cart checkout when AVAILABLE stock cannot cover lines (Stage 25)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'soft_stock_hold',
        description: 'Cart add reserves AVAILABLE → SOFT with 60s TTL (CONTEXT §4)',
        enabled: true,
        killSwitch: false,
    },
    {
        key: 'dpop_required',
        description: 'RFC 9449 DPoP proof required on high-security endpoints (payment checkout)',
        enabled: false,
        killSwitch: false,
    },
];
/**
 * Built-in promo codes — Redis `faltu:promos` may overlay by code key.
 * Stage 15–16: free delivery, fixed, or percent off subtotal.
 */
export const DEFAULT_PROMOS = [
    {
        code: 'FREEDEL',
        description: 'Free delivery on any order',
        kind: 'free_delivery',
        discountPaisa: 0,
        discountPercent: 0,
        minSubtotalPaisa: 0,
        enabled: true,
    },
    {
        code: 'SAVE50',
        description: '₹50 off when cart ≥ ₹100',
        kind: 'fixed_discount',
        discountPaisa: 5_000,
        discountPercent: 0,
        minSubtotalPaisa: 10_000,
        enabled: true,
    },
    {
        code: 'WELCOME20',
        description: '₹20 off when cart ≥ ₹50',
        kind: 'fixed_discount',
        discountPaisa: 2_000,
        discountPercent: 0,
        minSubtotalPaisa: 5_000,
        enabled: true,
    },
    {
        code: 'PCT10',
        description: '10% off when cart ≥ ₹50',
        kind: 'percent_discount',
        discountPaisa: 0,
        discountPercent: 10,
        minSubtotalPaisa: 5_000,
        enabled: true,
    },
];
//# sourceMappingURL=defaults.js.map