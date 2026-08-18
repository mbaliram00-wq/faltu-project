/**
 * Retail Media / Ad Platform (Roadmap Phase 4, §3.3.2): sponsored search,
 * cart injection, brand showcase, push notification ads. Self-serve campaign
 * builder for brands. Billing: CPC ₹2-22 + CPM ₹120-850. KV prototype, no
 * finance/PSP/ledger depth. True ROAS computed on net price (MRP overstates
 * 40-60%).
 */

export type AdFormat = 'sponsored_search' | 'cart_injection' | 'brand_showcase' | 'push';
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'ended';

export interface Campaign {
  id: string;
  advertiserId: string;
  name: string;
  format: AdFormat;
  budgetPaisa: number;
  cpcBidPaisa: number;
  cpmBidPaisa: number;
  status: CampaignStatus;
  createdAt: string;
}

export interface DeliverySample {
  impressions: number;
  clicks: number;
  spendPaisa: number;
  /** Sales revenue attributed at net price (the TRUTH). */
  netRevenuePaisa: number;
  /** Sales revenue at MRP (flatters ROAS — the trap). */
  mrpRevenuePaisa: number;
}

export interface CampaignStats {
  campaignId: string;
  spendPaisa: number;
  impressions: number;
  clicks: number;
  ctrPct: number;
  trueRoas: number;
  platformRoas: number;
  /** % by which MRP-based ROAS overstates true ROAS. */
  mrpOverstatementPct: number;
}

export interface RetailMediaKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Spec billing bands (paisa): CPC ₹2-22, CPM ₹120-850. */
export const CPC_MIN_PAISA = 2_00;
export const CPC_MAX_PAISA = 22_00;
export const CPM_MIN_PAISA = 120_00;
export const CPM_MAX_PAISA = 850_00;

const CAMPAIGN_KEY = (id: string) => `faltu:ad:campaign:${id}`;
const STATS_KEY = (id: string) => `faltu:ad:stats:${id}`;
const INDEX_KEY = (advertiserId: string) => `faltu:ad:campaigns:${advertiserId}`;

const ALLOWED_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ['active', 'ended'],
  active: ['paused', 'ended'],
  paused: ['active', 'ended'],
  ended: [],
};

/** Expected impressions from budget at CPM. */
export function expectedImpressions(budgetPaisa: number, cpmPaisa: number): number {
  if (budgetPaisa <= 0 || cpmPaisa <= 0) return 0;
  return Math.floor((budgetPaisa / cpmPaisa) * 1000);
}

/** Expected clicks from budget at CPC. */
export function expectedClicks(budgetPaisa: number, cpcPaisa: number): number {
  if (budgetPaisa <= 0 || cpcPaisa <= 0) return 0;
  return Math.floor(budgetPaisa / cpcPaisa);
}

/** Click → order conversion at a given rate (benchmark: 3-8%). */
export function expectedConversions(clicks: number, conversionRate: number): number {
  return Math.round(clicks * conversionRate);
}

/** ROAS on net price (true) or MRP (platform) — revenue/spend. */
export function trueRoas(revenuePaisa: number, spendPaisa: number): number {
  if (spendPaisa <= 0) return 0;
  return Math.round((revenuePaisa / spendPaisa) * 10) / 10;
}

/** % by which MRP revenue inflates ROAS vs net price (40-60% trap). */
export function roasOverstatement(netPaisa: number, mrpPaisa: number): number {
  if (netPaisa <= 0) return 0;
  return Math.round(((mrpPaisa - netPaisa) / netPaisa) * 100);
}

/** Throws if bids fall outside spec bands. */
export function assertBidBand(input: { cpcPaisa: number; cpmPaisa: number }): void {
  if (input.cpcPaisa < CPC_MIN_PAISA || input.cpcPaisa > CPC_MAX_PAISA) {
    throw new Error(`cpc ${input.cpcPaisa}p outside band ₹2-22`);
  }
  if (input.cpmPaisa < CPM_MIN_PAISA || input.cpmPaisa > CPM_MAX_PAISA) {
    throw new Error(`cpm ${input.cpmPaisa}p outside band ₹120-850`);
  }
}

export class RetailMediaService {
  private readonly kv: RetailMediaKv;

  constructor(kv: RetailMediaKv) {
    this.kv = kv;
  }

  async createCampaign(input: {
    advertiserId: string;
    name: string;
    format: AdFormat;
    budgetPaisa: number;
    cpcBidPaisa: number;
    cpmBidPaisa: number;
  }): Promise<Campaign> {
    assertBidBand({ cpcPaisa: input.cpcBidPaisa, cpmPaisa: input.cpmBidPaisa });
    const c: Campaign = {
      id: `cmp_${crypto.randomUUID().slice(0, 8)}`,
      advertiserId: input.advertiserId,
      name: input.name,
      format: input.format,
      budgetPaisa: input.budgetPaisa,
      cpcBidPaisa: input.cpcBidPaisa,
      cpmBidPaisa: input.cpmBidPaisa,
      status: 'draft',
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(CAMPAIGN_KEY(c.id), JSON.stringify(c));
    const index = JSON.parse((await this.kv.get(INDEX_KEY(c.advertiserId))) ?? '[]') as string[];
    index.push(c.id);
    await this.kv.set(INDEX_KEY(c.advertiserId), JSON.stringify(index));
    return c;
  }

  async getCampaign(id: string): Promise<Campaign | null> {
    const raw = await this.kv.get(CAMPAIGN_KEY(id));
    return raw ? (JSON.parse(raw) as Campaign) : null;
  }

  async listCampaigns(advertiserId: string): Promise<Campaign[]> {
    const ids = JSON.parse((await this.kv.get(INDEX_KEY(advertiserId))) ?? '[]') as string[];
    const out: Campaign[] = [];
    for (const id of ids) {
      const raw = await this.kv.get(CAMPAIGN_KEY(id));
      if (raw) out.push(JSON.parse(raw) as Campaign);
    }
    return out;
  }

  async transition(id: string, to: CampaignStatus): Promise<Campaign> {
    const c = await this.getCampaign(id);
    if (!c) throw new Error('campaign not found');
    if (!ALLOWED_TRANSITIONS[c.status]!.includes(to)) {
      throw new Error(`${c.status} → ${to} not allowed`);
    }
    c.status = to;
    await this.kv.set(CAMPAIGN_KEY(id), JSON.stringify(c));
    return c;
  }

  async recordDelivery(id: string, sample: DeliverySample): Promise<void> {
    const c = await this.getCampaign(id);
    if (!c) throw new Error('campaign not found');
    const existing = JSON.parse((await this.kv.get(STATS_KEY(id))) ?? 'null') as {
      samples: DeliverySample[];
    } | null;
    const samples = existing?.samples ?? [];
    samples.push(sample);
    await this.kv.set(STATS_KEY(id), JSON.stringify({ samples }));
  }

  async campaignStats(id: string): Promise<CampaignStats | null> {
    const c = await this.getCampaign(id);
    const raw = await this.kv.get(STATS_KEY(id));
    if (!c || !raw) return null;
    const { samples } = JSON.parse(raw) as { samples: DeliverySample[] };
    if (samples.length === 0) {
      return {
        campaignId: id,
        spendPaisa: 0,
        impressions: 0,
        clicks: 0,
        ctrPct: 0,
        trueRoas: 0,
        platformRoas: 0,
        mrpOverstatementPct: 0,
      };
    }
    const impressions = samples.reduce((a, s) => a + s.impressions, 0);
    const clicks = samples.reduce((a, s) => a + s.clicks, 0);
    const spendPaisa = samples.reduce((a, s) => a + s.spendPaisa, 0);
    const netPaisa = samples.reduce((a, s) => a + s.netRevenuePaisa, 0);
    const mrpPaisa = samples.reduce((a, s) => a + s.mrpRevenuePaisa, 0);
    return {
      campaignId: id,
      spendPaisa,
      impressions,
      clicks,
      ctrPct: impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : 0,
      trueRoas: trueRoas(netPaisa, spendPaisa),
      platformRoas: trueRoas(mrpPaisa, spendPaisa),
      mrpOverstatementPct: roasOverstatement(netPaisa, mrpPaisa),
    };
  }
}

/** In-memory KV for tests/dev. */
export function memRetailMediaKv(): RetailMediaKv {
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

export { retailMediaRoutes } from './routes.js';
export type { RetailMediaRouteDeps } from './routes.js';
export { defaultProjectedDelivery } from './routes.js';

/** C.3 — Sponsored listing ranking V1 (Zepto-Atom-style): active campaigns
 *  ranked by relevance × bid share. Relevance caps bid dominance so a
 *  barely-relevant high bidder cannot outrank a highly-relevant one. */
export interface SponsoredCampaign {
  productId: string;
  name: string;
  bidCpcPaisa: number;
  relevance: number; // 0..1 (search/category relevance of the ad)
  status: CampaignStatus;
}

export interface SponsoredRank {
  productId: string;
  score: number; // 0..1
}

export function sponsoredRanking(campaigns: SponsoredCampaign[]): SponsoredRank[] {
  return campaigns
    .filter((c) => c.status === 'active')
    .map((c) => {
      const bidRatio = Math.min(1, Math.max(0, c.bidCpcPaisa / CPC_MAX_PAISA));
      const relevance = Math.min(1, Math.max(0, c.relevance));
      return { productId: c.productId, score: relevance * (0.3 + 0.7 * bidRatio) };
    })
    .sort((a, b) => b.score - a.score);
}

/** C.3 V2 — PIN-code-level analytics for brand partners (Zepto Atom
 *  pattern): delivery samples roll up per PIN code. */
export interface PinDeliverySample {
  pin: string;
  impressions: number;
  clicks: number;
  spendPaisa: number;
  netRevenuePaisa: number;
}

export interface PinStats {
  pin: string;
  impressions: number;
  clicks: number;
  spendPaisa: number;
  netRevenuePaisa: number;
  ctrPct: number;
  roas: number;
}

export function pinLevelStats(deliveries: PinDeliverySample[]): PinStats[] {
  const byPin = new Map<string, PinDeliverySample>();
  for (const d of deliveries) {
    const acc = byPin.get(d.pin) ?? { pin: d.pin, impressions: 0, clicks: 0, spendPaisa: 0, netRevenuePaisa: 0 };
    acc.impressions += d.impressions;
    acc.clicks += d.clicks;
    acc.spendPaisa += d.spendPaisa;
    acc.netRevenuePaisa += d.netRevenuePaisa;
    byPin.set(d.pin, acc);
  }
  return [...byPin.values()]
    .map((a) => ({
      pin: a.pin,
      impressions: a.impressions,
      clicks: a.clicks,
      spendPaisa: a.spendPaisa,
      netRevenuePaisa: a.netRevenuePaisa,
      ctrPct: a.impressions === 0 ? 0 : Math.round((a.clicks / a.impressions) * 1000) / 10,
      roas: a.spendPaisa === 0 ? 0 : Math.round((a.netRevenuePaisa / a.spendPaisa) * 10) / 10,
    }))
    .sort((a, b) => b.spendPaisa - a.spendPaisa);
}

export function topPins(stats: PinStats[], n: number): PinStats[] {
  return stats.slice(0, Math.max(0, n));
}
export { parseAnalyticsQuery, runAnalyticsQuery, METRICS } from './nlp-analytics.js';
export type { AnalyticsQuery, AnalyticsMetric, AnalyticsDimension, AnalyticsTimeRange } from './nlp-analytics.js';
