/**
 * locationSubtitle — the delivery promise under the address (Blinkit puts its
 * minutes on the location bar, not in a chip below it).
 *
 * City SLA only (`~N min`), never a rider position; null when there is no
 * honest promise to make, so LocationBar keeps its own fallback lines.
 */

export interface LocationPromiseInput {
  serviceable: boolean | null;
  serviceError: string | null;
  delivery: { etaMinutes: number | null; openNow: boolean; openLocal: string } | null;
}

export function locationSubtitle(input: LocationPromiseInput): string | null {
  // The check itself failed — unknown is not a promise. LocationBar shows its
  // own "Can't check delivery" retry line.
  if (input.serviceError) return null;
  if (input.serviceable === false) return null;
  const d = input.delivery;
  if (!d) return null;
  if (d.openNow === false) return d.openLocal ? `Opens ${d.openLocal}` : null;
  if (d.etaMinutes != null) return `~${d.etaMinutes} min`;
  return null;
}
