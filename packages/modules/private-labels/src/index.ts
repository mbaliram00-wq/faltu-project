/**
 * Private Labels (Roadmap Phase 4, §3.3.1 — CRITICAL margin lever): white-label
 * brands via contract manufacturers. 2-3 focus categories (staples, home
 * cleaning, dairy), 25-40% gross margin target vs 9% third-party, 25% mix
 * benchmark (Instamart Noice). KV overlay, no schema migration (prototype).
 */

export interface PrivateLabelBrand {
  id: string;
  name: string;
  /** Contract manufacturer (Instamart uses ~70 for Noice). */
  manufacturer: string;
  /** Focus categories the brand sells into. */
  categories: string[];
  status: 'active' | 'retired';
  createdAt: string;
}

export interface ProductOverlay {
  productId: string;
  brandId: string;
  category: string;
  /** COGS from the contract manufacturer, paisa. */
  costPaisa: number;
  /** Buyer list price, paisa. */
  listPricePaisa: number;
  /** Computed at tag time: grossMarginPct(cost, list). */
  marginPct: number;
  updatedAt: string;
}

export interface MarginStats {
  brandId: string;
  count: number;
  avgMarginPct: number;
  costTotalPaisa: number;
  listTotalPaisa: number;
  marginTotalPaisa: number;
}

export interface PrivateLabelsKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Spec: private label margins 25-40% vs 9% third-party gross margin. */
export const TARGET_MARGIN_MIN_PCT = 25;
export const TARGET_MARGIN_MAX_PCT = 40;

const BRAND_KEY = (id: string) => `faltu:pl:brand:${id}`;
const PRODUCT_KEY = (productId: string) => `faltu:pl:product:${productId}`;
const BRANDS_INDEX = 'faltu:pl:brands';
const CATEGORY_INDEX = (category: string) => `faltu:pl:cat:${category}`;

/** Gross margin, paisa-exact: (list − cost) / list. */
export function grossMarginPct(costPaisa: number, listPaisa: number): number {
  if (listPaisa <= 0) throw new Error('list price must be positive');
  return Math.round(((listPaisa - costPaisa) / listPaisa) * 100);
}

/** Share of total sales coming from private labels (Noice benchmark: 25%). */
export function mixShare(brandPaisa: number, totalPaisa: number): number {
  if (totalPaisa <= 0) return 0;
  return Math.round((brandPaisa / totalPaisa) * 100);
}

/** Per-category private label mix (margin contribution tracked separately per doc). */
export function categoryMix(sales: Record<string, { brandPaisa: number; totalPaisa: number }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [cat, s] of Object.entries(sales)) {
    out[cat] = mixShare(s.brandPaisa, s.totalPaisa);
  }
  return out;
}

/** One sold line as fed to salesMixFromItems (caller maps from OrderItem rows). */
export interface SalesItem {
  productId: string;
  /** Product category; null buckets under 'unknown'. */
  category: string | null;
  quantity: number;
  unitPricePaisa: number;
}

/**
 * Brand-vs-total paisa per category from sold lines. Pure — the caller owns
 * the order query and the private-label membership test.
 */
export function salesMixFromItems(
  items: SalesItem[],
  isBrand: (productId: string) => boolean,
): Record<string, { brandPaisa: number; totalPaisa: number }> {
  const out: Record<string, { brandPaisa: number; totalPaisa: number }> = {};
  for (const it of items) {
    const s = (out[it.category ?? 'unknown'] ??= { brandPaisa: 0, totalPaisa: 0 });
    const paisa = it.unitPricePaisa * it.quantity;
    s.totalPaisa += paisa;
    if (isBrand(it.productId)) s.brandPaisa += paisa;
  }
  return out;
}

export class PrivateLabelService {
  private readonly kv: PrivateLabelsKv;

  constructor(kv: PrivateLabelsKv) {
    this.kv = kv;
  }

  async registerBrand(input: { name: string; manufacturer: string; categories: string[] }): Promise<PrivateLabelBrand> {
    const brand: PrivateLabelBrand = {
      id: `pl_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name,
      manufacturer: input.manufacturer,
      categories: input.categories,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(BRAND_KEY(brand.id), JSON.stringify(brand));
    const index = JSON.parse((await this.kv.get(BRANDS_INDEX)) ?? '[]') as string[];
    index.push(brand.id);
    await this.kv.set(BRANDS_INDEX, JSON.stringify(index));
    return brand;
  }

  async listBrands(): Promise<PrivateLabelBrand[]> {
    const ids = JSON.parse((await this.kv.get(BRANDS_INDEX)) ?? '[]') as string[];
    const out: PrivateLabelBrand[] = [];
    for (const id of ids) {
      const raw = await this.kv.get(BRAND_KEY(id));
      if (raw) out.push(JSON.parse(raw) as PrivateLabelBrand);
    }
    return out;
  }

  async getBrand(id: string): Promise<PrivateLabelBrand | null> {
    const raw = await this.kv.get(BRAND_KEY(id));
    return raw ? (JSON.parse(raw) as PrivateLabelBrand) : null;
  }

  /** Tag a catalog product as white-label. Rejects cost >= list (margin <= 0). */
  async tagProduct(input: {
    productId: string;
    brandId: string;
    category: string;
    costPaisa: number;
    listPricePaisa: number;
  }): Promise<ProductOverlay> {
    const margin = grossMarginPct(input.costPaisa, input.listPricePaisa);
    if (margin <= 0) {
      throw new Error(`cost ${input.costPaisa}p exceeds or equals list ${input.listPricePaisa}p`);
    }
    const o: ProductOverlay = {
      productId: input.productId,
      brandId: input.brandId,
      category: input.category,
      costPaisa: input.costPaisa,
      listPricePaisa: input.listPricePaisa,
      marginPct: margin,
      updatedAt: new Date().toISOString(),
    };
    await this.kv.set(PRODUCT_KEY(input.productId), JSON.stringify(o));
    const catIndex = JSON.parse((await this.kv.get(CATEGORY_INDEX(input.category))) ?? '[]') as string[];
    if (!catIndex.includes(input.productId)) {
      catIndex.push(input.productId);
      await this.kv.set(CATEGORY_INDEX(input.category), JSON.stringify(catIndex));
    }
    return o;
  }

  async getOverlay(productId: string): Promise<ProductOverlay | null> {
    const raw = await this.kv.get(PRODUCT_KEY(productId));
    return raw ? (JSON.parse(raw) as ProductOverlay) : null;
  }

  async overlaysByCategory(category: string): Promise<ProductOverlay[]> {
    const ids = JSON.parse((await this.kv.get(CATEGORY_INDEX(category))) ?? '[]') as string[];
    const out: ProductOverlay[] = [];
    for (const id of ids) {
      const raw = await this.kv.get(PRODUCT_KEY(id));
      if (raw) out.push(JSON.parse(raw) as ProductOverlay);
    }
    return out;
  }

  /** Aggregate margin contribution per brand (spec: track separately). */
  async marginStats(brandId: string): Promise<MarginStats | null> {
    const brands = await this.listBrands();
    const found = brands.some((b) => b.id === brandId);
    if (!found) return null;
    const cats = (await this.getBrand(brandId))!.categories;
    const overlays: ProductOverlay[] = [];
    for (const cat of cats) {
      overlays.push(...(await this.overlaysByCategory(cat)));
    }
    const owned = overlays.filter((o) => o.brandId === brandId);
    if (owned.length === 0) {
      return { brandId, count: 0, avgMarginPct: 0, costTotalPaisa: 0, listTotalPaisa: 0, marginTotalPaisa: 0 };
    }
    const costTotalPaisa = owned.reduce((a, o) => a + o.costPaisa, 0);
    const listTotalPaisa = owned.reduce((a, o) => a + o.listPricePaisa, 0);
    return {
      brandId,
      count: owned.length,
      avgMarginPct: Math.round(owned.reduce((a, o) => a + o.marginPct, 0) / owned.length),
      costTotalPaisa,
      listTotalPaisa,
      marginTotalPaisa: listTotalPaisa - costTotalPaisa,
    };
  }
}

/** In-memory KV for tests/dev. */
export function memPrivateLabelKv(): PrivateLabelsKv {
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

export { privateLabelRoutes } from './routes.js';
export type { PrivateLabelRouteDeps } from './routes.js';
