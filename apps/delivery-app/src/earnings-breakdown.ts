/**
 * S2.14 — Earnings transparency: per-segment breakdown with percentages.
 */

export interface Earnings {
  deliveryPaisa: number;
  tipPaisa: number;
  surgePaisa: number;
  platformFeePaisa: number;
}

export interface EarningSegment {
  label: string;
  paisa: number;
  pct: number;
}

export function earningsBreakdown(e: Earnings): EarningSegment[] {
  const total = e.deliveryPaisa + e.tipPaisa + e.surgePaisa + e.platformFeePaisa;
  const segs: EarningSegment[] = [
    { label: 'delivery', paisa: e.deliveryPaisa, pct: 0 },
    { label: 'tip', paisa: e.tipPaisa, pct: 0 },
    { label: 'surge', paisa: e.surgePaisa, pct: 0 },
    { label: 'platform fee', paisa: e.platformFeePaisa, pct: 0 },
  ];
  let pctSum = 0;
  const withPct = segs.map((s, i) => {
    const pct = total <= 0 ? 0 : Math.round((s.paisa / total) * 100);
    pctSum += pct;
    return { ...s, pct };
  });
  // distribute rounding remainder on the largest segment
  if (total > 0) {
    const rem = 100 - pctSum;
    if (rem !== 0) {
      const biggest = withPct.reduce((a, b) => (b.paisa > a.paisa ? b : a));
      biggest.pct += rem;
    }
  }
  return withPct;
}
