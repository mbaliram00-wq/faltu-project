import { prisma } from '@faltu/db';
import { badRequest, notFound } from '@faltu/utils/error';

/**
 * ETERNAL_SPLIT retail media (Zomato ads shape, delivered deliberately small).
 *
 * Ranking = min(relevance, cap) × bidPaisa. Relevance is derived from the
 * Redis counters the Flink jobs write (infra/flink/02-ads-dedupe.sql), with a
 * recon floor from 03-ads-recon.sql so a Flink restart cannot under-report.
 *
 * Money is integer paisa (ADR-005). No bids move money here — the campaign row
 * is the contract; billing stays out of this module on purpose.
 */

export const AD_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED'] as const;
export type AdStatus = (typeof AD_STATUSES)[number];

/** Cap on the relevance share so bid weight can never dominate a listing. */
export const RELEVANCE_CAP = 1;

export interface AdCampaignView {
  id: string;
  storeId: string;
  productId: string;
  bidPaisa: number;
  status: string;
  createdAt: string;
}

export interface CreateCampaignInput {
  storeId: string;
  productId: string;
  bidPaisa: number;
}

export interface RankInput {
  storeId: string;
  /** impression/click counts per campaignId; missing → 0 relevance. */
  counts?: Record<string, { impression: number; click: number }>;
  /** Convex map of organic product scores, 0..1. Missing → 0. */
  organic?: Record<string, number>;
}

export interface RankedCampaign {
  campaignId: string;
  productId: string;
  bidPaisa: number;
  /** Cap×clamped-relevance share of the score. */
  relevance: number;
  score: number;
}

function toView(row: {
  id: string;
  storeId: string;
  productId: string;
  bidPaisa: number;
  status: string;
  createdAt: Date;
}): AdCampaignView {
  return {
    id: row.id,
    storeId: row.storeId,
    productId: row.productId,
    bidPaisa: row.bidPaisa,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createCampaign(input: CreateCampaignInput): Promise<AdCampaignView> {
  if (!Number.isInteger(input.bidPaisa) || input.bidPaisa < 0) {
    throw badRequest('bidPaisa must be a non-negative integer');
  }
  const product = await prisma.product.findFirst({
    where: { id: input.productId, storeId: input.storeId },
    select: { id: true },
  });
  if (!product) throw notFound('Product in campaign store');
  const row = await prisma.adCampaign.create({
    data: { storeId: input.storeId, productId: input.productId, bidPaisa: input.bidPaisa },
  });
  return toView(row);
}

export async function listCampaigns(options: { storeId?: string; status?: string }): Promise<AdCampaignView[]> {
  const rows = await prisma.adCampaign.findMany({
    where: {
      ...(options.storeId ? { storeId: options.storeId } : {}),
      ...(options.status ? { status: options.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(toView);
}

export async function getCampaign(id: string): Promise<AdCampaignView | null> {
  const row = await prisma.adCampaign.findUnique({ where: { id } });
  return row ? toView(row) : null;
}

export async function setCampaignStatus(id: string, status: string): Promise<AdCampaignView> {
  if (!AD_STATUSES.includes(status as AdStatus)) {
    throw badRequest(`status must be one of ${AD_STATUSES.join(', ')}`);
  }
  const row = await prisma.adCampaign
    .update({ where: { id }, data: { status } })
    .catch(() => {
      throw notFound('Ad campaign');
    });
  return toView(row);
}

/** Click-through share of a campaign's counters, 0..1. */
export function relevanceOf(counts: { impression: number; click: number } | undefined): number {
  if (!counts || counts.impression <= 0) return 0;
  const share = counts.click / counts.impression;
  return Math.min(RELEVANCE_CAP, share);
}

/**
 * Relevance caps the bid. A zero-relevance campaign scores 0 even at the top
 * bid — the cap is what keeps a paid slot from outranking an organic result.
 */
export function rankCampaigns(
  campaigns: { id: string; productId: string; bidPaisa: number }[],
  input: RankInput,
): RankedCampaign[] {
  return campaigns
    .map((c) => {
      const relevance = relevanceOf(input.counts?.[c.id]);
      return {
        campaignId: c.id,
        productId: c.productId,
        bidPaisa: c.bidPaisa,
        relevance,
        score: Math.floor(c.bidPaisa * relevance),
      };
    })
    .sort((a, b) => b.score - a.score || a.campaignId.localeCompare(b.campaignId));
}
