/**
 * Private Labels (Roadmap Phase 3 CRITICAL, ECOSYSTEM_FUTURE_PROOF §3.3.1):
 * house-brand assortment planning + margin math. Target 25% mix in staples /
 * home cleaning / dairy; margins 25-40% vs ~9% third-party. Paisa-exact,
 * deterministic; product metadata lives in a KV overlay (no schema migration).
 */

export interface PlProduct {
  id: string;
  name: string;
  category: string | null;
  pricePaisa: number;
}

export interface PlMeta {
  productId: string;
  /** house brand, e.g. 'WerOne' */
  brand: string;
  /** landed cost per unit (paisa) */
  costPaisa: number;
  createdAt: string;
}

export interface PlKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const META_KEY = (productId: string) => `werone:pl:meta:${productId}`;

/** Default categories for the launch phase (staples, home cleaning, dairy). */
export const PL_CATEGORIES = ['staples', 'home-cleaning', 'dairy'];

/** Default landed-cost assumption when supplier cost unknown: 70% of list. */
export const DEFAULT_COST_FACTOR = 0.7;

/**
 * List price for a target margin: price = ceil(cost / (1 - margin)).
 * Returns price AND the realized margin (>= target when cost exact).
 */
export function recommendListPrice(costPaisa: number, targetMarginPct: number): {
  listPaisa: number;
  realizedMarginPct: number;
} {
  const listPaisa = Math.max(
    1,
    Math.ceil(costPaisa / (1 - targetMarginPct / 100)),
  );
  return { listPaisa, realizedMarginPct: marginOn(listPaisa, costPaisa) };
}

/** Margin percentage of list price: (list - cost) / list. */
export function marginOn(listPaisa: number, costPaisa: number): number {
  if (listPaisa <= 0) return 0;
  return Math.round(((listPaisa - costPaisa) / listPaisa) * 1000) / 10;
}

/**
 * Assortment plan: top-selling products in PL categories, sorted by sales
 * volume, with cost assumption + recommended list price + margin lift.
 */
export function planPrivateLabelAssortment(opts: {
  products: PlProduct[];
  /** productId → units sold (desc = priority) */
  sales: Record<string, number>;
  categories?: string[];
  targetCount?: number;
  targetMarginPct?: number;
  costFactor?: number;
}): {
  productId: string;
  name: string;
  category: string;
  currentPaisa: number;
  costEstimatePaisa: number;
  recommendedPaisa: number;
  currentMarginPct: number;
  targetMarginPct: number;
  marginLiftPct: number;
  unitsSold: number;
}[] {
  const categories = opts.categories ?? PL_CATEGORIES;
  const targetCount = opts.targetCount ?? 20;
  const targetMarginPct = opts.targetMarginPct ?? 35;
  const costFactor = opts.costFactor ?? DEFAULT_COST_FACTOR;
  return opts.products
    .filter((p) => p.category != null && categories.includes(p.category))
    .map((p) => {
      const costEstimatePaisa = Math.round(p.pricePaisa * costFactor);
      const recommended = recommendListPrice(costEstimatePaisa, targetMarginPct);
      return {
        productId: p.id,
        name: p.name,
        category: p.category as string,
        currentPaisa: p.pricePaisa,
        costEstimatePaisa,
        recommendedPaisa: recommended.listPaisa,
        currentMarginPct: marginOn(p.pricePaisa, costEstimatePaisa),
        targetMarginPct,
        marginLiftPct: recommended.realizedMarginPct - marginOn(p.pricePaisa, costEstimatePaisa),
        unitsSold: opts.sales[p.id] ?? 0,
      };
    })
    .sort((a, b) => b.unitsSold - a.unitsSold)
    .slice(0, targetCount);
}

/** Mix share: private-labeled products as % of assortment. */
export function privateLabelMix(products: PlProduct[], plProductIds: Set<string>): number {
  if (products.length === 0) return 0;
  const pl = products.filter((p) => plProductIds.has(p.id)).length;
  return Math.round((pl / products.length) * 1000) / 10;
}

export class PrivateLabelService {
  private readonly kv: PlKv;

  constructor(kv: PlKv) {
    this.kv = kv;
  }

  /** Register a private-label product with its landed cost. */
  async register(input: { productId: string; brand?: string; costPaisa: number }): Promise<PlMeta> {
    const meta: PlMeta = {
      productId: input.productId,
      brand: input.brand ?? 'WerOne',
      costPaisa: input.costPaisa,
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(META_KEY(input.productId), JSON.stringify(meta));
    return meta;
  }

  async getMeta(productId: string): Promise<PlMeta | null> {
    const raw = await this.kv.get(META_KEY(productId));
    return raw ? (JSON.parse(raw) as PlMeta) : null;
  }
}

/** In-memory KV for tests/dev. */
export function memPlKv(): PlKv {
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
