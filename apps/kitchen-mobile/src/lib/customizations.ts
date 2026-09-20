/**
 * Customer food customization (modifier / variant / add-on) helpers for the KDS.
 *
 * Canonical twin: `apps/kitchen-web/src/lib/customizations.ts`.
 *
 * Kitchen must never prepare against dropped modifiers. The API returns
 * `OrderItem.customizations` as untrusted JSON, so normalize defensively here
 * and keep formatting unit-testable rather than inlined in the board renderer.
 */

export interface Customization {
  name: string;
  value: string;
  pricePaisa?: number;
}

/** Normalize an unknown API value into safe customization rows. */
export function normalizeCustomizations(v: unknown): Customization[] {
  if (!Array.isArray(v)) return [];
  const out: Customization[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    if (typeof o['name'] !== 'string' || typeof o['value'] !== 'string') continue;
    if (!o['name'] || !o['value']) continue;
    out.push({
      name: o['name'],
      value: o['value'],
      ...(typeof o['pricePaisa'] === 'number' ? { pricePaisa: o['pricePaisa'] } : {}),
    });
  }
  return out;
}

/** One readable modifier line, e.g. `Size: Large` or `Extra cheese`. */
export function formatCustomization(c: Customization): string {
  // A modifier with a redundant name/value (e.g. "Extra cheese" / "yes") reads
  // better as just the value.
  if (c.name.toLowerCase() === c.value.toLowerCase()) return c.value;
  return `${c.name}: ${c.value}`;
}

/** Total customization count across an order's items (board-row badge). */
export function customizationCount(items: { customizations?: unknown }[] | undefined): number {
  if (!items) return 0;
  let n = 0;
  for (const it of items) n += normalizeCustomizations(it.customizations).length;
  return n;
}
