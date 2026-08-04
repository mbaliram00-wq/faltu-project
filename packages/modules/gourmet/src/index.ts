/**
 * Premium Gourmet Vertical (Roadmap Phase 3, §3.3.4): curated gourmet
 * section — curation ranking, premium pricing (20-30% over mass-market),
 * AOV tracking (target ₹550 → ₹700+). KV overlay, no schema migration.
 */

export interface GourmetOverlay {
  productId: string;
  /** curation order within the section (lower = higher) */
  rank: number;
  /** badge shown in buyer app */
  badge: string;
  /** premium list price (paisa) — computed from base + premiumPct */
  pricePaisa?: number;
  updatedAt: string;
}

export interface GourmetKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface CurationInput {
  id: string;
  name: string;
  pricePaisa: number;
  rating?: number | null;
  sales30d?: number;
}

/** Premium price: 20-30% above mass-market list, paisa-exact. */
export function premiumPrice(basePaisa: number, premiumPct: number): number {
  return Math.round(basePaisa * (1 + premiumPct / 100));
}

/**
 * Curated section: overlaid products sorted by rank, with premium prices
 * and badges. Rank fallback = sales×rating composite when no overlay yet.
 */
export function curatedSection(
  products: CurationInput[],
  overlay: Record<string, GourmetOverlay>,
  opts: { limit?: number; premiumPct?: number } = {},
): (CurationInput & { rank: number; badge: string; pricePaisa: number; premium: boolean })[] {
  const limit = opts.limit ?? 50;
  const premiumPct = opts.premiumPct ?? 25;
  return products
    .map((p) => {
      const o = overlay[p.id];
      const rank = o?.rank ?? Math.round((p.sales30d ?? 0) * (p.rating ?? 1) * 100) / 100;
      return {
        ...p,
        rank,
        badge: o?.badge ?? 'gourmet',
        pricePaisa: o?.pricePaisa ?? premiumPrice(p.pricePaisa, premiumPct),
        premium: Boolean(o),
      };
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit);
}

// ---------- AOV tracking ----------

export interface AovEvent {
  basketPaisa: number;
  hasGourmet: boolean;
  at: string;
}

export interface AovStats {
  count: number;
  totalPaisa: number;
  averagePaisa: number;
}

/** Aggregate stats for two cohorts (gourmet vs standard). */
export function aovStats(events: AovEvent[]): { gourmet: AovStats; standard: AovStats } {
  const by = (pred: (e: AovEvent) => boolean): AovStats => {
    const es = events.filter(pred);
    const totalPaisa = es.reduce((a, e) => a + e.basketPaisa, 0);
    return {
      count: es.length,
      totalPaisa,
      averagePaisa: es.length > 0 ? Math.round(totalPaisa / es.length) : 0,
    };
  };
  return { gourmet: by((e) => e.hasGourmet), standard: by((e) => !e.hasGourmet) };
}

/** AOV lift % of gourmet cohort over standard (0 when no standard data). */
export function aovLift(gourmet: AovStats, standard: AovStats): number {
  if (standard.averagePaisa === 0 || standard.count === 0) return 0;
  return Math.round(((gourmet.averagePaisa - standard.averagePaisa) / standard.averagePaisa) * 100);
}

export class GourmetService {
  private readonly kv: GourmetKv;

  constructor(kv: GourmetKv) {
    this.kv = kv;
  }

  /** Curate a product into the gourmet section. */
  async curate(input: { productId: string; rank: number; badge?: string; pricePaisa?: number }): Promise<GourmetOverlay> {
    const o: GourmetOverlay = {
      productId: input.productId,
      rank: input.rank,
      badge: input.badge ?? 'gourmet',
      pricePaisa: input.pricePaisa,
      updatedAt: new Date().toISOString(),
    };
    await this.kv.set(`werone:gourmet:${input.productId}`, JSON.stringify(o));
    return o;
  }

  async getOverlay(productId: string): Promise<GourmetOverlay | null> {
    const raw = await this.kv.get(`werone:gourmet:${productId}`);
    return raw ? (JSON.parse(raw) as GourmetOverlay) : null;
  }
}

/** In-memory KV for tests/dev. */
export function memGourmetKv(): GourmetKv {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}

export { gourmetRoutes } from './routes.js';
export type { GourmetRouteDeps } from './routes.js';
