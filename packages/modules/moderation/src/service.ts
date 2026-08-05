/**
 * Content moderation (CONTENT_MODERATION.md lite): Stage 1 pre-filter +
 * Stage 3 policy engine, FLAG/BLOCK → review queue. Deterministic only —
 * ML classifiers (DistilBERT/CLIP/XGBoost), image hashing, gRPC and support
 * ticket PII redaction are target design, not live.
 */
import { badRequest, notFound } from '@faltu/utils/error';
import {
  CONTENT_TYPES,
  blocklistPrefilter,
  builtinPrefilter,
  decide,
  policyPrefilter,
  priorityFor,
  type ContentType,
  type Decision,
} from './prefilter.js';

export const MODERATION_TEXT_LIMIT = 10_000;

export interface ModerationServiceDeps {
  prisma?: {
    moderationResult: {
      upsert: unknown;
    };
    blocklistEntry: {
      findMany: unknown;
      create: unknown;
      delete: unknown;
    };
    moderationReview: {
      create: unknown;
      findMany: unknown;
      update: unknown;
    };
  };
  now?: () => Date;
}

export interface ModerateInput {
  contentId: string;
  contentType: ContentType;
  text: string;
  category?: string;
}

export interface ModerateOutput {
  decision: Decision;
  rule: string | null;
  reasons: string[];
  reviewId: string | null;
}

export interface BlocklistEntryView {
  id: string;
  pattern: string;
  type: string;
  reason: string | null;
  action: string;
  enabled: boolean;
}

export interface ReviewView {
  id: string;
  contentId: string;
  contentType: string;
  priority: string;
  status: string;
  rule: string | null;
  reasons: string[];
  reviewedBy: string | null;
  escalatedAt: string | null;
  createdAt: string;
}

interface ModerationResultRow {
  id: string;
  contentId: string;
  contentType: string;
  decision: string;
  rule: string | null;
  reasons: string[];
  reviewerId: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

interface ModerationReviewRow {
  id: string;
  contentId: string;
  contentType: string;
  priority: string;
  status: string;
  rule: string | null;
  reasons: string[];
  reviewedBy: string | null;
  escalatedAt: Date | null;
  createdAt: Date;
}

function store(deps: ModerationServiceDeps) {
  if (!deps.prisma) throw new Error('moderation service requires prisma deps');
  const p = deps.prisma;
  return {
    upsertResult: p.moderationResult.upsert as (args: {
      where: { contentId: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    }) => Promise<ModerationResultRow>,
    listBlocklist: p.blocklistEntry.findMany as (args?: {
      where?: Record<string, unknown>;
    }) => Promise<BlocklistEntryView[]>,
    createBlocklist: p.blocklistEntry.create as (args: {
      data: Record<string, unknown>;
    }) => Promise<BlocklistEntryView>,
    deleteBlocklist: p.blocklistEntry.delete as (args: {
      where: { id: string };
    }) => Promise<BlocklistEntryView>,
    createReview: p.moderationReview.create as (args: {
      data: Record<string, unknown>;
    }) => Promise<ModerationReviewRow>,
    listReviews: p.moderationReview.findMany as (args?: {
      where?: Record<string, unknown>;
      orderBy?: Record<string, unknown>;
      take?: number;
    }) => Promise<ModerationReviewRow[]>,
    updateReview: p.moderationReview.update as (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<ModerationReviewRow>,
  };
}

function toReviewView(row: ModerationReviewRow): ReviewView {
  return {
    id: row.id,
    contentId: row.contentId,
    contentType: row.contentType,
    priority: row.priority,
    status: row.status,
    rule: row.rule,
    reasons: row.reasons,
    reviewedBy: row.reviewedBy,
    escalatedAt: row.escalatedAt ? row.escalatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function parseModerateInput(body: unknown): ModerateInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  if (typeof o['contentId'] !== 'string' || o['contentId'].length === 0 || o['contentId'].length > 200) {
    throw badRequest('contentId required (string ≤ 200)');
  }
  if (typeof o['contentType'] !== 'string' || !CONTENT_TYPES.includes(o['contentType'] as ContentType)) {
    throw badRequest(`contentType must be one of: ${CONTENT_TYPES.join(', ')}`);
  }
  if (typeof o['text'] !== 'string' || o['text'].length === 0 || o['text'].length > MODERATION_TEXT_LIMIT) {
    throw badRequest(`text required (≤ ${MODERATION_TEXT_LIMIT} chars)`);
  }
  if (o['category'] !== undefined && typeof o['category'] !== 'string') {
    throw badRequest('category must be a string');
  }
  return {
    contentId: o['contentId'],
    contentType: o['contentType'] as ContentType,
    text: o['text'],
    category: typeof o['category'] === 'string' ? o['category'] : undefined,
  };
}

/**
 * Moderate text: built-ins + DB blocklist (hard gate), then policy rules.
 * BLOCK → result + P0 review (appeal surface); FLAG → result + P2 review
 * (24h review SLA); ALLOW → result only.
 */
export async function moderateText(deps: ModerationServiceDeps, input: ModerateInput): Promise<ModerateOutput> {
  const s = store(deps);
  const hits = [
    ...builtinPrefilter(input.text),
    ...blocklistPrefilter(input.text, await s.listBlocklist({ where: { enabled: true } })),
    ...policyPrefilter(input.text, input.category),
  ];
  const { decision, rule, reasons } = decide(hits);

  await s.upsertResult({
    where: { contentId: input.contentId },
    update: {
      contentType: input.contentType,
      decision,
      rule,
      reasons,
      reviewedAt: null,
      reviewerId: null,
    },
    create: {
      contentId: input.contentId,
      contentType: input.contentType,
      decision,
      rule,
      reasons,
    },
  });

  if (decision === 'ALLOW') {
    return { decision, rule, reasons, reviewId: null };
  }
  const review = await s.createReview({
    data: {
      contentId: input.contentId,
      contentType: input.contentType,
      priority: priorityFor(decision),
      status: 'PENDING',
      rule,
      reasons,
    },
  });
  return { decision, rule, reasons, reviewId: review.id };
}

export function parseBlocklistCreate(body: unknown): {
  pattern: string;
  type: 'exact' | 'regex';
  reason?: string;
  action?: 'BLOCK' | 'FLAG';
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
    throw badRequest('pattern required (string ≤ 256)');
  }
  if (o['type'] !== 'exact' && o['type'] !== 'regex') {
    throw badRequest('type must be exact or regex');
  }
  if (o['reason'] !== undefined && typeof o['reason'] !== 'string') {
    throw badRequest('reason must be a string');
  }
  if (o['action'] !== undefined && o['action'] !== 'BLOCK' && o['action'] !== 'FLAG') {
    throw badRequest('action must be BLOCK or FLAG');
  }
  return {
    pattern: o['pattern'],
    type: o['type'],
    reason: typeof o['reason'] === 'string' ? o['reason'] : undefined,
    action: o['action'] === 'FLAG' ? 'FLAG' : o['action'] === 'BLOCK' ? 'BLOCK' : undefined,
  };
}

export async function listBlocklistEntries(deps: ModerationServiceDeps): Promise<BlocklistEntryView[]> {
  return store(deps).listBlocklist({ where: { enabled: true } });
}

export async function createBlocklistEntry(
  deps: ModerationServiceDeps,
  input: ReturnType<typeof parseBlocklistCreate>,
): Promise<BlocklistEntryView> {
  return store(deps).createBlocklist({
    data: {
      pattern: input.pattern,
      type: input.type,
      reason: input.reason,
      action: input.action ?? 'BLOCK',
    },
  });
}

export async function deleteBlocklistEntry(deps: ModerationServiceDeps, id: string): Promise<void> {
  try {
    await store(deps).deleteBlocklist({ where: { id } });
  } catch {
    throw notFound('blocklist entry not found');
  }
}

export async function listReviews(
  deps: ModerationServiceDeps,
  status?: string,
): Promise<ReviewView[]> {
  const rows = await store(deps).listReviews({
    where: status && status !== 'ALL' ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(toReviewView);
}

export function parseReviewAction(body: unknown): 'APPROVE' | 'REJECT' | 'ESCALATE' {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const action = (body as Record<string, unknown>)['action'];
  if (action !== 'APPROVE' && action !== 'REJECT' && action !== 'ESCALATE') {
    throw badRequest('action must be APPROVE, REJECT or ESCALATE');
  }
  return action;
}

/**
 * Reviewer action: APPROVE overrules (result → ALLOW); REJECT keeps the
 * moderation decision; ESCALATE marks escalatedAt for ops.
 */
export async function reviewQueueItem(
  deps: ModerationServiceDeps,
  id: string,
  action: 'APPROVE' | 'REJECT' | 'ESCALATE',
  reviewerId?: string,
): Promise<ReviewView> {
  const s = store(deps);
  const data: Record<string, unknown> = { reviewedBy: reviewerId ?? null };
  const at = deps.now?.() ?? new Date();
  if (action === 'APPROVE') {
    data['status'] = 'APPROVED';
    data['reviewedAt'] = at;
  } else if (action === 'REJECT') {
    data['status'] = 'REJECTED';
    data['reviewedAt'] = at;
  } else {
    data['status'] = 'ESCALATED';
    data['escalatedAt'] = at;
  }
  let row: ModerationReviewRow;
  try {
    row = await s.updateReview({ where: { id }, data });
  } catch {
    throw notFound('review not found');
  }
  if (action === 'APPROVE') {
    await s.upsertResult({
      where: { contentId: row.contentId },
      update: { decision: 'ALLOW', reviewedAt: deps.now?.() ?? new Date() },
      create: {
        contentId: row.contentId,
        contentType: row.contentType,
        decision: 'ALLOW',
        rule: null,
        reasons: [],
      },
    });
  }
  return toReviewView(row);
}
