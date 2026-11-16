/**
 * Content moderation (CONTENT_MODERATION.md lite): Stage 1 pre-filter +
 * Stage 3 policy engine, FLAG/BLOCK → review queue. Deterministic only —
 * ML classifiers (DistilBERT/CLIP/XGBoost), image hashing, gRPC and support
 * ticket PII redaction are target design, not live.
 */
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import { isAdminRegexPatternValid, type AdminRegexMetricObserver } from './admin-regex.js';
import {
  classifyText,
  llmClassify,
  type TextClasses,
  type LlmClassification,
} from './classifier.js';
import {
  llmClassifyTicket,
  type TicketClassification,
} from './ticket-classifier.js';
import {
  CONTENT_TYPES,
  blocklistPrefilter,
  builtinPrefilter,
  decide,
  policyPrefilter,
  priorityFor,
  rulePrefilter,
  type ContentType,
  type Decision,
  type PolicyRuleView,
} from './prefilter.js';

export const MODERATION_TEXT_LIMIT = 10_000;

export interface ModerationServiceDeps {
  prisma?: {
    $transaction: unknown;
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
      updateMany: unknown;
      findUnique: unknown;
    };
    moderationRule: {
      findMany: unknown;
      create: unknown;
      update: unknown;
      delete: unknown;
    };
  };
  now?: () => Date;
  llm?: (text: string) => Promise<string>;
  /** Low-cardinality worker telemetry; observer failures are isolated in the worker guard. */
  onRegexMetric?: AdminRegexMetricObserver;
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
  /** Keyword classifier scores, persisted in ModerationResult.scores (Json). */
  classes: TextClasses;
  /** LLM intent classification; present when seam wired and review created. */
  llm?: LlmClassification;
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
    listRules: p.moderationRule.findMany as (args?: {
      where?: Record<string, unknown>;
    }) => Promise<PolicyRuleView[]>,
    createRule: p.moderationRule.create as (args: {
      data: Record<string, unknown>;
    }) => Promise<PolicyRuleView>,
    updateRule: p.moderationRule.update as (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<PolicyRuleView>,
    deleteRule: p.moderationRule.delete as (args: {
      where: { id: string };
    }) => Promise<PolicyRuleView>,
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
    updatePendingReview: p.moderationReview.updateMany as (args: {
      where: { id: string; status: 'PENDING' };
      data: Record<string, unknown>;
    }) => Promise<{ count: number }>,
    findReview: p.moderationReview.findUnique as (args: {
      where: { id: string };
    }) => Promise<ModerationReviewRow | null>,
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
  const [blocklistEntries, customRules] = await Promise.all([
    s.listBlocklist({ where: { enabled: true } }),
    s.listRules(),
  ]);
  const [blocklistHits, customRuleHits] = await Promise.all([
    blocklistPrefilter(input.text, blocklistEntries, deps.onRegexMetric),
    rulePrefilter(input.text, input.category, customRules, deps.onRegexMetric),
  ]);
  const hits = [
    ...builtinPrefilter(input.text),
    ...blocklistHits,
    ...policyPrefilter(input.text, input.category),
    ...customRuleHits,
  ];
  const { decision, rule, reasons } = decide(hits);
  const classes = classifyText(input.text);

  await s.upsertResult({
    where: { contentId: input.contentId },
    update: {
      contentType: input.contentType,
      decision,
      rule,
      reasons,
      scores: classes,
      reviewedAt: null,
      reviewerId: null,
    },
    create: {
      contentId: input.contentId,
      contentType: input.contentType,
      decision,
      rule,
      reasons,
      scores: classes,
    },
  });

  if (decision === 'ALLOW') {
    return { decision, rule, reasons, reviewId: null, classes, llm: undefined };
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
  // LLM only on review-worthy content: cost bounded to FLAG/BLOCK.
  const llm = deps.llm ? await llmClassify(input.text, { llm: deps.llm }) : undefined;
  return { decision, rule, reasons, reviewId: review.id, classes, llm };
}

/**
 * Validate custom patterns in the same bounded worker used at runtime.
 * No administrator-supplied regex is compiled on the API event loop.
 */
export async function assertAdminRegexPatternSafe(pattern: string): Promise<void> {
  if (!(await isAdminRegexPatternValid(pattern))) {
    throw badRequest('pattern is invalid or exceeds the moderation regex safety budget');
  }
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
  if (input.type === 'regex') await assertAdminRegexPatternSafe(input.pattern);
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

export interface RuleCreateInput {
  name: string;
  pattern: string;
  action: 'BLOCK' | 'FLAG';
  reason?: string;
  excludeCategories?: string[];
}

export interface RulePatchInput {
  pattern?: string;
  action?: 'BLOCK' | 'FLAG';
  reason?: string | null;
  excludeCategories?: string[];
  enabled?: boolean;
}

const RULE_NAME_RE = /^[a-z0-9_]{1,64}$/;

export function parseRuleCreate(body: unknown): RuleCreateInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  if (typeof o['name'] !== 'string' || !RULE_NAME_RE.test(o['name'])) {
    throw badRequest('name required (lowercase letters, digits, _; ≤ 64)');
  }
  if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
    throw badRequest('pattern required (string ≤ 256)');
  }
  if (o['action'] !== undefined && o['action'] !== 'BLOCK' && o['action'] !== 'FLAG') {
    throw badRequest('action must be BLOCK or FLAG');
  }
  if (o['reason'] !== undefined && typeof o['reason'] !== 'string') {
    throw badRequest('reason must be a string');
  }
  if (o['excludeCategories'] !== undefined && !Array.isArray(o['excludeCategories'])) {
    throw badRequest('excludeCategories must be an array of strings');
  }
  return {
    name: o['name'],
    pattern: o['pattern'],
    action: o['action'] === 'FLAG' ? 'FLAG' : 'BLOCK',
    reason: typeof o['reason'] === 'string' ? o['reason'] : undefined,
    excludeCategories: Array.isArray(o['excludeCategories'])
      ? o['excludeCategories'].filter((x): x is string => typeof x === 'string')
      : undefined,
  };
}

export function parseRulePatch(body: unknown): RulePatchInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  const patch: RulePatchInput = {};
  if ('pattern' in o) {
    if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
      throw badRequest('pattern must be a string ≤ 256');
    }
    patch.pattern = o['pattern'];
  }
  if ('action' in o) {
    if (o['action'] !== 'BLOCK' && o['action'] !== 'FLAG') throw badRequest('action must be BLOCK or FLAG');
    patch.action = o['action'];
  }
  if ('reason' in o) {
    if (o['reason'] !== null && typeof o['reason'] !== 'string') throw badRequest('reason must be a string or null');
    patch.reason = o['reason'] as string | null;
  }
  if ('excludeCategories' in o) {
    if (!Array.isArray(o['excludeCategories'])) throw badRequest('excludeCategories must be an array of strings');
    patch.excludeCategories = o['excludeCategories'].filter((x): x is string => typeof x === 'string');
  }
  if ('enabled' in o) {
    if (typeof o['enabled'] !== 'boolean') throw badRequest('enabled must be boolean');
    patch.enabled = o['enabled'];
  }
  if (Object.keys(patch).length === 0) {
    throw badRequest('at least one of pattern, action, reason, excludeCategories, enabled required');
  }
  return patch;
}

export async function listRules(deps: ModerationServiceDeps): Promise<PolicyRuleView[]> {
  return store(deps).listRules({ where: { enabled: true } });
}

export async function listAllRules(deps: ModerationServiceDeps): Promise<PolicyRuleView[]> {
  return store(deps).listRules({});
}

export async function createRule(
  deps: ModerationServiceDeps,
  input: RuleCreateInput,
): Promise<PolicyRuleView> {
  await assertAdminRegexPatternSafe(input.pattern);
  return store(deps).createRule({
    data: {
      name: input.name,
      pattern: input.pattern,
      action: input.action,
      reason: input.reason,
      excludeCategories: input.excludeCategories ?? [],
    },
  });
}

export async function updateRule(
  deps: ModerationServiceDeps,
  id: string,
  patch: RulePatchInput,
): Promise<PolicyRuleView> {
  if (patch.pattern !== undefined) await assertAdminRegexPatternSafe(patch.pattern);
  try {
    return await store(deps).updateRule({ where: { id }, data: { ...patch } });
  } catch {
    throw notFound('moderation rule not found');
  }
}

export async function deleteRule(deps: ModerationServiceDeps, id: string): Promise<void> {
  try {
    await store(deps).deleteRule({ where: { id } });
  } catch {
    throw notFound('moderation rule not found');
  }
}

export const SLA_MS: Record<string, number> = {
  P0: 24 * 60 * 60 * 1000,
  P2: 48 * 60 * 60 * 1000,
};

export interface SlaScanInput {
  /** Override the per-priority SLA (ms). Ops knob; default = SLA table. */
  olderThanMs?: number;
}

export function parseSlaScan(body: unknown): SlaScanInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const raw = (body as Record<string, unknown>)['olderThanMs'];
  if (raw === undefined) return {};
  const n = Math.floor(Number(raw));
  if (!Number.isInteger(n) || n < 0) {
    throw badRequest('olderThanMs must be a non-negative integer (ms)');
  }
  return { olderThanMs: n };
}

/**
 * SLA cron hook: PENDING reviews past their priority SLA (P0 = 24h, P2 = 48h)
 * get status → ESCALATED + escalatedAt. Idempotent — only PENDING rows move.
 */
export async function escalateOverdueReviews(
  deps: ModerationServiceDeps,
  input: SlaScanInput = {},
): Promise<ReviewView[]> {
  const s = store(deps);
  const now = deps.now?.() ?? new Date();
  const rows = await s.listReviews({ where: { status: 'PENDING' } });
  const cutoffFor = (p: string) => {
    const sla = SLA_MS[p];
    return input.olderThanMs ?? (sla !== undefined ? sla : SLA_MS['P2'] as number);
  };
  const escalated: ReviewView[] = [];
  for (const row of rows) {
    const cutoff = now.getTime() - cutoffFor(row.priority);
    if (row.createdAt.getTime() >= cutoff) continue;
    // A reviewer may have acted after this scan read the pending row. The
    // conditional update prevents SLA escalation from overwriting that decision.
    const claimed = await s.updatePendingReview({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'ESCALATED', escalatedAt: now },
    });
    if (claimed.count !== 1) continue;
    const next = await s.findReview({ where: { id: row.id } });
    if (next) escalated.push(toReviewView(next));
  }
  return escalated;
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
  const prisma = deps.prisma;
  const runTransaction = prisma?.$transaction as
    | ((callback: (tx: {
        moderationReview: {
          updateMany: (args: {
            where: { id: string; status: 'PENDING' };
            data: Record<string, unknown>;
          }) => Promise<{ count: number }>;
          findUnique: (args: { where: { id: string } }) => Promise<ModerationReviewRow | null>;
        };
        moderationResult: {
          upsert: (args: {
            where: { contentId: string };
            update: Record<string, unknown>;
            create: Record<string, unknown>;
          }) => Promise<ModerationResultRow>;
        };
      }) => Promise<ReviewView>) => Promise<ReviewView>)
    | undefined;

  if (typeof runTransaction !== 'function') {
    throw new Error('moderation review decisions require Prisma transaction support');
  }

  const at = deps.now?.() ?? new Date();
  const data: Record<string, unknown> = { reviewedBy: reviewerId ?? null };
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

  return runTransaction.call(prisma, async (tx) => {
    // Claim only a PENDING review. PostgreSQL rechecks the predicate after
    // waiting on a concurrent update, so only one reviewer/SLA action wins.
    const claimed = await tx.moderationReview.updateMany({
      where: { id, status: 'PENDING' },
      data,
    });
    if (claimed.count !== 1) {
      const current = await tx.moderationReview.findUnique({ where: { id } });
      if (!current) throw notFound('review');
      throw conflict('moderation review is no longer pending', {
        code: 'MODERATION_REVIEW_NOT_PENDING',
        currentStatus: current.status,
      });
    }

    const row = await tx.moderationReview.findUnique({ where: { id } });
    if (!row) throw notFound('review');

    if (action === 'APPROVE') {
      // Keep the review decision and the effective moderation result atomic.
      // A failed result write rolls the review status back to PENDING.
      await tx.moderationResult.upsert({
        where: { contentId: row.contentId },
        update: {
          decision: 'ALLOW',
          reviewerId: reviewerId ?? null,
          reviewedAt: at,
        },
        create: {
          contentId: row.contentId,
          contentType: row.contentType,
          decision: 'ALLOW',
          rule: null,
          reasons: [],
          reviewerId: reviewerId ?? null,
          reviewedAt: at,
        },
      });
    }

    return toReviewView(row);
  });
}

export function parseReplySuggestions(body: unknown): { text: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const text = (body as Record<string, unknown>)['text'];
  if (typeof text !== 'string' || text.length === 0 || text.length > MODERATION_TEXT_LIMIT) {
    throw badRequest(`text required (≤ ${MODERATION_TEXT_LIMIT} chars)`);
  }
  return { text };
}

export function parseClassifyInput(body: unknown): { text: string } {
  return parseReplySuggestions(body);
}

const REPLY_DRAFTS_JSON_RE = /\[[^\]]*\]/;

/**
 * AI reply suggestions (ai-integration-plan.md B.6): LLM drafts when the
 * seam is wired, deterministic canned templates otherwise. Always 3.
 */
export async function suggestReplyDrafts(
  text: string,
  deps: { llm?: (text: string) => Promise<string> } = {},
): Promise<string[]> {
  if (deps.llm) {
    try {
      const raw = await deps.llm(text);
      const match = raw.match(REPLY_DRAFTS_JSON_RE);
      if (match) {
        const parsed: unknown = JSON.parse(match[0]);
        if (Array.isArray(parsed)) {
          const drafts = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
          if (drafts.length === 3) return drafts;
        }
      }
    } catch {
      // fall through to deterministic fallback
    }
  }
  const quote = text.length > 120 ? `${text.slice(0, 120)}…` : text;
  return [
    `Thanks for reaching out. We've noted: "${quote}". We're looking into it and will get back to you shortly.`,
    `Sorry for the trouble. To help resolve "${quote}", please share your order ID and we'll investigate right away.`,
    `This needs a closer look. We're escalating "${quote}" to our senior support team — expect an update within 24 hours.`,
  ];
}

export interface ClassifyReviewOutput {
  classes: TextClasses;
  llm?: LlmClassification;
  ticket: TicketClassification;
}

/** Classifier for review queue (deterministic + LLM seam when wired). */
export async function classifyForReview(
  text: string,
  deps: { llm?: (text: string) => Promise<string> } = {},
): Promise<ClassifyReviewOutput> {
  const classes = classifyText(text);
  const llm = deps.llm ? await llmClassify(text, deps) : undefined;
  const ticket = await llmClassifyTicket(text, deps);
  return { classes, llm, ticket };
}
