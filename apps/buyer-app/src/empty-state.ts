/**
 * Empty-state factory — zero orders, zero cart, no saved address, no internet.
 * Each kind maps to one CTA + body. The consumer wraps `statusText` in
 * `role="status" aria-atomic="true"` (per UX rule "Contextual Live Badge Updates")
 * and marks `iconSvg` decorative (`aria-hidden="true"`).
 */

export type EmptyKind = 'orders' | 'cart' | 'address' | 'offline';

export interface EmptyState {
  kind: EmptyKind;
  /** Decorative inline SVG (kebab-case attrs so raw-HTML keeps stroke styling).
   *  Consumer must render with `aria-hidden="true"`. */
  iconSvg: string;
  title: string;
  body: string;
  cta: string;
  /** Stable copy for the live region. */
  statusText: string;
}

const CART_SVG =
  '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="9" cy="20" r="1.5" />' +
  '<circle cx="18" cy="20" r="1.5" />' +
  '<path d="M2 3h3l2.7 13.4a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.76L21 8H6" />' +
  '</svg>';

const PIN_SVG =
  '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M12 22s8-7 8-13a8 8 0 0 0-16 0c0 6 8 13 8 13z" />' +
  '<circle cx="12" cy="9" r="3" />' +
  '</svg>';

const WIFI_OFF_SVG =
  '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M2 8.5a16 16 0 0 1 20 0" />' +
  '<path d="M5 12.5a11 11 0 0 1 14 0" />' +
  '<path d="M8.5 16.5a6 6 0 0 1 7 0" />' +
  '<path d="M2 2l20 20" />' +
  '</svg>';

const BAG_SVG =
  '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M6 2l3 5h6l3-5" />' +
  '<path d="M3 7h18l-1.5 13a2 2 0 0 1-2 1.8H6.5a2 2 0 0 1-2-1.8L3 7z" />' +
  '</svg>';

const COPY: Record<EmptyKind, { iconSvg: string; title: string; body: string; cta: string }> = {
  orders: {
    iconSvg: BAG_SVG,
    title: 'No orders yet',
    body: 'Your past orders will show up here. Reorder any of them with one tap.',
    cta: 'Browse stores',
  },
  cart: {
    iconSvg: CART_SVG,
    title: 'Your cart is empty',
    body: 'Add items from any store to start an order.',
    cta: 'Start shopping',
  },
  address: {
    iconSvg: PIN_SVG,
    title: 'No saved addresses',
    body: 'Add a delivery address to checkout faster next time.',
    cta: 'Add address',
  },
  offline: {
    iconSvg: WIFI_OFF_SVG,
    title: "You're offline",
    body: 'Check your connection and try again. We saved your cart.',
    cta: 'Retry',
  },
};

export function emptyState(kind: EmptyKind): EmptyState {
  const c = COPY[kind];
  return { kind, ...c, statusText: c.title };
}
