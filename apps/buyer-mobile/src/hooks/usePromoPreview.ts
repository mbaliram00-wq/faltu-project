/**
 * usePromoPreview — live validation of a promo code against the current cart.
 *
 * Mirrors the server's checkout pricing (packages/modules/cart + order
 * service): a fixed or percent discount capped at the subtotal, a minimum
 * subtotal gate, and free delivery. The server still re-applies the code at
 * checkout — this is a preview so the bill and the sticky total never lie.
 */
import { useEffect, useState } from 'react';
import type { PromoPreview } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';

export interface PromoState {
  preview: PromoPreview | null;
  /** Validation error for the typed code (unknown, expired, disabled…). */
  error: string;
  checking: boolean;
  /** Discount the server would apply right now (integer paisa). */
  discountPaisa: number;
  /** Promo waives the delivery fee. */
  freeDelivery: boolean;
  /** Paisa still needed to reach the promo's minimum (0 = satisfied). */
  missingPaisa: number;
}

const IDLE: PromoState = {
  preview: null,
  error: '',
  checking: false,
  discountPaisa: 0,
  freeDelivery: false,
  missingPaisa: 0,
};

/** Server math: fixed discount wins over percent, both capped at the subtotal. */
export function discountFor(
  preview: PromoPreview | null,
  subtotalPaisa: number,
): number {
  if (!preview) return 0;
  const fixed = Math.max(0, Math.trunc(preview.discountPaisa || 0));
  const pct = Math.max(0, Math.trunc(preview.discountPercent || 0));
  const raw = fixed > 0 ? fixed : pct > 0 ? Math.floor((subtotalPaisa * pct) / 100) : 0;
  return Math.min(raw, Math.max(0, subtotalPaisa));
}

export function usePromoPreview(code: string, subtotalPaisa: number): PromoState {
  const api = getApiClient();
  const trimmed = code.trim().toUpperCase();
  const [state, setState] = useState<PromoState>(IDLE);

  useEffect(() => {
    if (!trimmed) {
      setState(IDLE);
      return;
    }
    let live = true;
    // Debounced: the code is typed one character at a time.
    const t = setTimeout(() => {
      setState((s) => ({ ...s, checking: true }));
      api
        .applyPromo(trimmed)
        .then((preview) => {
          if (!live) return;
          const min = Math.max(0, Math.trunc(preview.minSubtotalPaisa || 0));
          setState({
            preview,
            error: '',
            checking: false,
            discountPaisa: discountFor(preview, subtotalPaisa),
            freeDelivery: preview.freeDelivery === true,
            missingPaisa: min > subtotalPaisa ? min - subtotalPaisa : 0,
          });
        })
        .catch((e: unknown) => {
          if (!live) return;
          const msg =
            (e as { message?: string })?.message ?? 'Promo code not valid';
          setState({ ...IDLE, error: msg });
        });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [trimmed, subtotalPaisa, api]);

  return state;
}
