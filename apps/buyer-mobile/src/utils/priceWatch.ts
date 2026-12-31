/**
 * P2-05 — cart price-change detection.
 * Compares merged cart lines against the previous snapshot; only real
 * (≥1 paisa) prices participate so thin/unmerged lines never false-alarm.
 * A store switch resets the snapshot (different cart entirely).
 */
export interface PriceSnapshot {
  storeId: string | null;
  prices: Record<string, number>;
}

/** One line whose unit price moved since the last snapshot. */
export interface PriceChange {
  productId: string;
  beforePaisa: number;
  afterPaisa: number;
}

export interface PriceWatchResult {
  changed: boolean;
  /** Every line that moved this pass — the banner names them, never a bare alert. */
  changes: PriceChange[];
  snapshot: PriceSnapshot;
}

interface PricedLine {
  productId: string;
  unitPricePaisa?: number;
}

function capture(storeId: string | null, lines: PricedLine[]): PriceSnapshot {
  const prices: Record<string, number> = {};
  for (const line of lines) {
    const p = line.unitPricePaisa ?? 0;
    if (p > 0 && line.productId) prices[line.productId] = p;
  }
  return { storeId, prices };
}

/**
 * Diff against prev, then always re-capture so one change alerts once and a
 * later change alerts again. First sighting of a line (menu merge, add) is
 * not a change — it simply joins the snapshot.
 */
export function watchPrices(
  prev: PriceSnapshot,
  storeId: string | null,
  lines: PricedLine[],
): PriceWatchResult {
  if (prev.storeId !== storeId) {
    return { changed: false, changes: [], snapshot: capture(storeId, lines) };
  }
  const changes: PriceChange[] = [];
  for (const line of lines) {
    const before = prev.prices[line.productId];
    const now = line.unitPricePaisa ?? 0;
    if (before && before > 0 && now > 0 && before !== now) {
      changes.push({ productId: line.productId, beforePaisa: before, afterPaisa: now });
    }
  }
  return { changed: changes.length > 0, changes, snapshot: capture(storeId, lines) };
}

/** Outcome for the Cart effect: `changes: null` keeps an already-visible alert. */
export function reconcilePriceChanges(
  prev: PriceSnapshot,
  storeId: string | null,
  lines: PricedLine[],
): { snapshot: PriceSnapshot; changes: PriceChange[] | null } {
  if (lines.length === 0) {
    return { snapshot: { storeId: null, prices: {} }, changes: [] };
  }
  const storeChanged = prev.storeId !== storeId;
  const r = watchPrices(prev, storeId, lines);
  if (r.changes.length > 0) return { snapshot: r.snapshot, changes: r.changes };
  if (storeChanged) return { snapshot: r.snapshot, changes: [] };
  return { snapshot: r.snapshot, changes: null };
}
