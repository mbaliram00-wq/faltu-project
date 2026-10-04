/**
 * pdpState — pure decision functions for the grocery Product Detail screen.
 * No React, no RN: unit-testable in plain vitest.
 */
import { stepperState } from '@faltu/buyer-app';

/** Sticky-bar CTA state — one of these, never a mix. */
export type PdpCtaMode =
  | 'loading'
  | 'error'
  | 'offline'
  | 'unserviceable'
  | 'price_unknown'
  | 'oos'
  | 'add'
  | 'stepper';

export interface PdpCtaInput {
  /** Resolved product (from route params or GET /products/:id). */
  hasProduct: boolean;
  /** GET /products/:id in flight. */
  refreshing: boolean;
  /** Last fetch failed (may still have stale product to show). */
  fetchFailed: boolean;
  online: boolean;
  /** null = not yet checked. */
  serviceable: boolean | null;
  pricePaisa: number | null;
  available: number | null;
  cartQty: number;
}

export interface PdpCta {
  mode: PdpCtaMode;
  /** Caption under the price when the CTA is blocked; null for add/stepper. */
  hint: string | null;
  /** Whether CartStepper is interactive. */
  enabled: boolean;
}

/**
 * Priority order: boot states first (loading/error), then environment
 * (offline/unserviceable), then product truth (price/stock), then cart.
 * Fetch failure WITH a product on screen keeps the stale product usable —
 * connectivity shows as the offline banner instead of a dead CTA.
 */
export function pdpCtaState(input: PdpCtaInput): PdpCta {
  if (!input.hasProduct) {
    if (input.refreshing) return { mode: 'loading', hint: 'Loading product…', enabled: false };
    if (input.fetchFailed) return { mode: 'error', hint: "Couldn't load this product", enabled: false };
    // Product-less, not fetching, not failed: still settling — treat as loading.
    return { mode: 'loading', hint: 'Loading product…', enabled: false };
  }
  if (!input.online) return { mode: 'offline', hint: "You're offline — reconnect to order", enabled: false };
  if (input.serviceable === false)
    return { mode: 'unserviceable', hint: 'Not deliverable to your address', enabled: false };
  if (input.pricePaisa == null || !Number.isFinite(input.pricePaisa) || input.pricePaisa <= 0)
    return { mode: 'price_unknown', hint: 'Price unavailable', enabled: false };
  if (input.available === 0) return { mode: 'oos', hint: 'Out of stock', enabled: false };

  const st = stepperState({ available: input.available }, input.cartQty);
  return {
    mode: st.mode,
    hint: st.mode === 'stepper' ? st.caption || null : null,
    enabled: true,
  };
}

export interface PdpDiscount {
  savePaisa: number;
  mrpPaisa: number;
  /** round(save / mrp * 100) — never negative, never shown when save <= 0. */
  pct: number;
}

/**
 * Discount truth: mrpPaisa wins when it is strictly above pricePaisa;
 * legacy savingsPaisa is the fallback. Equal mrp = no discount (MRP == MRP,
 * not a "sale").
 */
export function pdpDiscount(
  pricePaisa: number,
  mrpPaisa?: number | null,
  savingsPaisa?: number | null,
): PdpDiscount | null {
  if (!Number.isFinite(pricePaisa) || pricePaisa <= 0) return null;
  if (mrpPaisa != null && Number.isFinite(mrpPaisa) && mrpPaisa > pricePaisa) {
    const save = Math.round(mrpPaisa - pricePaisa);
    return { savePaisa: save, mrpPaisa: Math.round(mrpPaisa), pct: Math.round((save / Math.round(mrpPaisa)) * 100) };
  }
  if (savingsPaisa != null && Number.isFinite(savingsPaisa) && savingsPaisa > 0) {
    const mrp = pricePaisa + savingsPaisa;
    return { savePaisa: Math.round(savingsPaisa), mrpPaisa: mrp, pct: Math.round((savingsPaisa / mrp) * 100) };
  }
  return null;
}

/**
 * Seed names carry the pack ("Amul Butter 200g") while packSize has it too
 * ("200 g") — display them once. Tolerant whitespace/case so "200 g" strips
 * from "...200g". No strip when name would be left empty (name IS the pack).
 */
export function splitProductName(
  name: string,
  packSize?: string | null,
): { title: string; pack: string | null } {
  const trimmed = name.trim();
  const pack = packSize?.trim() || null;
  if (!pack) return { title: trimmed, pack: null };
  const pattern = pack
    .split(/\s+/)
    .map((chunk) => chunk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*');
  let re: RegExp;
  try {
    re = new RegExp(`\\s*${pattern}\\s*$`, 'i');
  } catch {
    return { title: trimmed, pack };
  }
  const stripped = trimmed.replace(re, '').trim();
  if (!stripped) return { title: trimmed, pack };
  return { title: stripped, pack };
}
