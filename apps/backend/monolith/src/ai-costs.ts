import type { CallInfo } from '@faltu/ai-gateway';

export interface AiCostRow {
  feature: string;
  calls: number;
  costPaisa: number;
  tokens: number;
  latencyMs: number;
  cached: number;
  degraded: number;
}

// ponytail: in-memory registry — resets on restart; persist to PG only when
// budgets/spend visibility needs to survive deploys.
const perFeature = new Map<string, AiCostRow>();

/** Test hook — clears all counters. */
export function resetAiCosts(): void {
  perFeature.clear();
}

export function recordAiCall(info: CallInfo): void {
  const row = perFeature.get(info.feature) ?? {
    feature: info.feature,
    calls: 0,
    costPaisa: 0,
    tokens: 0,
    latencyMs: 0,
    cached: 0,
    degraded: 0,
  };
  row.calls += 1;
  row.costPaisa += info.costPaisa;
  row.tokens += info.tokens;
  row.latencyMs += info.latencyMs;
  if (info.cached) row.cached += 1;
  if (info.degraded) row.degraded += 1;
  perFeature.set(info.feature, row);
}

export function aiCostSnapshot(): AiCostRow[] {
  return [...perFeature.values()]
    .map((r) => ({ ...r, latencyMs: Math.round(r.latencyMs / r.calls) }))
    .sort((a, b) => b.costPaisa - a.costPaisa);
}