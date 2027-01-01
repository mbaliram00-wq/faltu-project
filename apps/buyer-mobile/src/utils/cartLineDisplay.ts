import { formatPaisa } from '../components/PriceText';

export interface CartLineCustomization {
  name?: string | null;
  value?: string | null;
  pricePaisa?: number | null;
}

/** Per-portion add-on total. Server order/cart totals fold this into unit price. */
export function customizationExtraPaisa(
  customizations: readonly CartLineCustomization[] | null | undefined,
): number {
  return (customizations ?? []).reduce((sum, c) => sum + Math.round(Number(c?.pricePaisa) || 0), 0);
}

/** Human-readable selected add-ons, matching CartItemRow's wording. */
export function formatCustomizations(
  customizations: readonly CartLineCustomization[] | null | undefined,
): string {
  return (customizations ?? [])
    .map((c) => {
      const label = c.value ? (c.name ? `${c.name}: ${c.value}` : c.value) : (c.name ?? '');
      const extra = Math.round(Number(c.pricePaisa) || 0);
      return extra > 0 ? `${label} +${formatPaisa(extra)}` : label;
    })
    .filter(Boolean)
    .join(', ');
}
