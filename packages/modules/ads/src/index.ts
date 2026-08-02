/**
 * Retail Media / Ad Platform lite (Roadmap Phase 3, §3.3.2): sponsored
 * product search + brand campaigns. Billing CPC ₹2-₹22 / CPM ₹120-₹850.
 * Pure TS over a string KV; boost stage plugs between RRF fusion and final
 * ranking in catalog search.
 */

export type Campaign = {
  id: string;
  brandId: string;
  brandName: string;
  status: 'active' | 'paused' | 'exhausted';
  budgetPaisa: number;
  spendPaisa: number;
  /** product ids promoted (sponsored search) */
  productIds: string[];
  targeting: {
    category?: string;
    keywords?: string[];
  };
  bids: {
    cpcPaisa: number;
    cpmPaisa: number;
  };
  createdAt: string;
};

export type AdsKv = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

export type SponsoredItem = {
  productId: string;
  campaignId: string;
  bidPaisa: number;
};

const CAMPAIGN_KEY = (id: string) => `werone:ads:campaign:${id}`;
const BRAND_KEY = (brandId: string) => `werone:ads:brand:${brandId}`;
const CATEGORY_KEY = (category: string) => `werone:ads:cat:${category.toLowerCase()}`;
const KEYWORD_KEY = (kw: string) => `werone:ads:kw:${kw.toLowerCase()}`;

/** Campaign candidates matching a search context, active + budgeted. */
export function matchCampaigns(campaigns: Campaign[], ctx: { category?: string; query?: string }): Campaign[] {
  const q = (ctx.query ?? '').toLowerCase();
  return campaigns.filter((c) => {
    if (c.status !== 'active') return false;
    if (c.spendPaisa >= c.budgetPaisa) return false;
    if (c.targeting.category && c.targeting.category.toLowerCase() !== (ctx.category ?? '').toLowerCase()) return false;
    if (c.targeting.keywords?.length) {
      if (!c.targeting.keywords.some((kw) => q.includes(kw.toLowerCase()))) return false;
    }
    return true;
  });
}

/**
 * Sponsored boost: insert sponsored products above organic per CPC bid,
 * capped count, organic duplicates promoted in place. Returns ranked items
 * with a `sponsored` flag for the buyer UI.
 */
export function boostSponsored(
  organic: Array<{ id: string }>,
  campaigns: Campaign[],
  ctx: { category?: string; query?: string },
  opts: { maxSponsored?: number } = {},
): Array<{ id: string; sponsored?: boolean; campaignId?: string }> {
  const max = opts.maxSponsored ?? 3;
  const matched = matchCampaigns(campaigns, ctx).sort((a, b) => b.bids.cpcPaisa - a.bids.cpcPaisa);
  const organicIds = new Set(organic.map((p) => p.id));
  const out: Array<{ id: string; sponsored?: boolean; campaignId?: string }> = [];
  const inserted = new Set<string>();
  let sponsoredCount = 0;
  for (const c of matched) {
    for (const pid of c.productIds) {
      if (sponsoredCount >= max) break;
      if (inserted.has(pid)) continue;
      inserted.add(pid);
      out.push({ id: pid, sponsored: true, campaignId: c.id });
      sponsoredCount += 1;
    }
    if (sponsoredCount >= max) break;
  }
  for (const p of organic) {
    if (inserted.has(p.id)) {
      // organic duplicate → keep at organic position, flag sponsored
      out.push({ id: p.id, sponsored: true, campaignId: undefined });
    } else {
      out.push({ id: p.id });
    }
    void organicIds;
  }
  return out;
}

/** CPC billing: charge the campaign on a click. */
export async function recordClick(kv: AdsKv, campaignId: string): Promise<boolean> {
  const c = await loadCampaign(kv, campaignId);
  if (!c || c.status !== 'active') return false;
  if (c.spendPaisa + c.bids.cpcPaisa > c.budgetPaisa) {
    c.status = 'exhausted';
    await saveCampaign(kv, c);
    return false;
  }
  c.spendPaisa += c.bids.cpcPaisa;
  await saveCampaign(kv, c);
  return true;
}

/** CPM billing: charge for 1000 impressions. */
export async function recordImpressions(kv: AdsKv, campaignId: string, count: number): Promise<boolean> {
  const c = await loadCampaign(kv, campaignId);
  if (!c || c.status !== 'active') return false;
  const units = Math.floor(count / 1000);
  if (units < 1) return false;
  const charge = units * c.bids.cpmPaisa;
  if (c.spendPaisa + charge > c.budgetPaisa) {
    c.status = 'exhausted';
    await saveCampaign(kv, c);
    return false;
  }
  c.spendPaisa += charge;
  await saveCampaign(kv, c);
  return true;
}

export class AdPlatform {
  private readonly kv: AdsKv;

  constructor(kv: AdsKv) {
    this.kv = kv;
  }

  async createCampaign(input: Omit<Campaign, 'id' | 'spendPaisa' | 'status' | 'createdAt'>): Promise<Campaign> {
    const campaign: Campaign = {
      ...input,
      id: crypto.randomUUID(),
      spendPaisa: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    await saveCampaign(this.kv, campaign);
    await this._index(BRAND_KEY(campaign.brandId), campaign.id);
    if (campaign.targeting.category) {
      await this._index(CATEGORY_KEY(campaign.targeting.category), campaign.id);
    }
    for (const kw of campaign.targeting.keywords ?? []) {
      await this._index(KEYWORD_KEY(kw), campaign.id);
    }
    return campaign;
  }

  async getCampaign(id: string): Promise<Campaign | null> {
    return loadCampaign(this.kv, id);
  }

  /** Pause / resume / budget top-up. */
  async updateCampaign(id: string, patch: Partial<Pick<Campaign, 'status' | 'budgetPaisa' | 'bids'>>): Promise<Campaign | null> {
    const c = await loadCampaign(this.kv, id);
    if (!c) return null;
    Object.assign(c, patch);
    if (patch.budgetPaisa !== undefined && c.spendPaisa < c.budgetPaisa && c.status === 'exhausted') {
      c.status = 'active';
    }
    await saveCampaign(this.kv, c);
    return c;
  }

  async recordClick(campaignId: string): Promise<boolean> {
    return recordClick(this.kv, campaignId);
  }

  async recordImpressions(campaignId: string, count: number): Promise<boolean> {
    return recordImpressions(this.kv, campaignId, count);
  }

  private async _index(key: string, campaignId: string): Promise<void> {
    const raw = await this.kv.get(key);
    const ids = raw ? ((JSON.parse(raw) as string[]) ?? []) : [];
    if (!ids.includes(campaignId)) {
      ids.push(campaignId);
      await this.kv.set(key, JSON.stringify(ids));
    }
  }
}

export async function loadCampaign(kv: AdsKv, id: string): Promise<Campaign | null> {
  const raw = await kv.get(CAMPAIGN_KEY(id));
  return raw ? (JSON.parse(raw) as Campaign) : null;
}

export async function saveCampaign(kv: AdsKv, c: Campaign): Promise<void> {
  await kv.set(CAMPAIGN_KEY(c.id), JSON.stringify(c));
}

/** In-memory KV for tests/dev. */
export function memAdsKv(): AdsKv {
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
