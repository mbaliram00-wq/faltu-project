import { describe, it, expect } from 'vitest';
import {
  moderateText,
  assertAdminRegexPatternSafe,
  createBlocklistEntry,
  deleteBlocklistEntry,
  listReviews,
  reviewQueueItem,
  createRule,
  updateRule,
  deleteRule,
  listAllRules,
  escalateOverdueReviews,
  suggestReplyDrafts,
  parseReplySuggestions,
  classifyForReview,
} from './service.js';
import type { ModerationServiceDeps } from './service.js';
import {
  builtinPrefilter,
  blocklistPrefilter,
  policyPrefilter,
  decide,
  rulePrefilter,
  type PolicyRuleView,
} from './prefilter.js';

interface ReviewRow {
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

interface ResultRow {
  id: string;
  contentId: string;
  contentType: string;
  decision: string;
  rule: string | null;
  reasons: string[];
  scores?: unknown;
  reviewerId: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

type RuleRow = {
  id: string;
  name: string;
  pattern: string;
  action: 'BLOCK' | 'FLAG';
  reason: string | null;
  excludeCategories: string[];
  enabled: boolean;
};

function makeDeps(overrides: Partial<ModerationServiceDeps> = {}): ModerationServiceDeps & {
  blocklist: Map<string, { id: string; pattern: string; type: string; reason: string | null; action: string; enabled: boolean }>;
  reviews: Map<string, ReviewRow>;
  results: Map<string, ResultRow>;
  rules: Map<string, RuleRow>;
} {
  const blocklist = new Map<
    string,
    { id: string; pattern: string; type: string; reason: string | null; action: string; enabled: boolean }
  >();
  const reviews = new Map<string, ReviewRow>();
  const results = new Map<string, ResultRow>();
  const rules = new Map<string, RuleRow>();
  let transactionTarget: unknown;
  const deps: ModerationServiceDeps & {
    blocklist: typeof blocklist;
    reviews: typeof reviews;
    results: typeof results;
    rules: typeof rules;
  } = {
    blocklist,
    reviews,
    results,
    rules,
    prisma: {
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
        const reviewSnapshot = new Map(reviews);
        const resultSnapshot = new Map(results);
        try {
          return await callback(transactionTarget);
        } catch (error) {
          reviews.clear();
          for (const [id, row] of reviewSnapshot) reviews.set(id, row);
          results.clear();
          for (const [id, row] of resultSnapshot) results.set(id, row);
          throw error;
        }
      },
      moderationResult: {
        upsert: async (args: {
          where: { contentId: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = [...results.values()].find((r) => r.contentId === args.where.contentId);
          const row: ResultRow = existing
            ? { ...existing, ...args.update } as ResultRow
            : ({
                id: `res-${results.size + 1}`,
                createdAt: new Date('2026-01-01T00:00:00Z'),
                reviewerId: null,
                reviewedAt: null,
                ...args.create,
              } as ResultRow);
          results.set(row.id, row);
          return row;
        },
      },
      blocklistEntry: {
        findMany: async (args: { where?: { enabled?: boolean } } = {}) => {
          return [...blocklist.values()].filter((e) =>
            args.where?.enabled === undefined || args.where.enabled === e.enabled
          );
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const row = {
            id: `bl-${blocklist.size + 1}`,
            reason: null,
            action: 'BLOCK',
            enabled: true,
            ...args.data,
          } as { id: string; pattern: string; type: string; reason: string | null; action: string; enabled: boolean };
          blocklist.set(row.id, row);
          return row;
        },
        delete: async (args: { where: { id: string } }) => {
          const row = blocklist.get(args.where.id);
          if (!row) throw new Error('not found');
          blocklist.delete(args.where.id);
          return row;
        },
      },
      moderationRule: {
        findMany: async (args: { where?: { enabled?: boolean } } = {}) => {
          return [...rules.values()].filter((r) =>
            args.where?.enabled === undefined || args.where.enabled === r.enabled
          );
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const row = {
            id: `rule-${rules.size + 1}`,
            reason: null,
            action: 'BLOCK' as const,
            excludeCategories: [] as string[],
            enabled: true,
            ...args.data,
          } as RuleRow;
          rules.set(row.id, row);
          return row;
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = rules.get(args.where.id);
          if (!row) throw new Error('not found');
          const next = { ...row, ...args.data } as RuleRow;
          rules.set(row.id, next);
          return next;
        },
        delete: async (args: { where: { id: string } }) => {
          const row = rules.get(args.where.id);
          if (!row) throw new Error('not found');
          rules.delete(args.where.id);
          return row;
        },
      },
      moderationReview: {
        create: async (args: { data: Record<string, unknown> }) => {
          const row = {
            id: `rev-${reviews.size + 1}`,
            status: 'PENDING',
            reviewedBy: null,
            escalatedAt: null,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            ...args.data,
          } as ReviewRow;
          reviews.set(row.id, row);
          return row;
        },
        findMany: async (args: { where?: { status?: string }; orderBy?: unknown; take?: number } = {}) => {
          const out = [...reviews.values()];
          const status = args.where?.status;
          if (status) return out.filter((r) => r.status === status);
          return out;
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = reviews.get(args.where.id);
          if (!row) throw new Error('not found');
          const updated = { ...row, ...args.data } as ReviewRow;
          reviews.set(row.id, updated);
          return updated;
        },
        updateMany: async (args: {
          where: { id: string; status: string };
          data: Record<string, unknown>;
        }) => {
          const row = reviews.get(args.where.id);
          if (!row || row.status !== args.where.status) return { count: 0 };
          reviews.set(row.id, { ...row, ...args.data } as ReviewRow);
          return { count: 1 };
        },
        findUnique: async (args: { where: { id: string } }) => reviews.get(args.where.id) ?? null,
      },
    },
    ...overrides,
  };
  transactionTarget = deps.prisma;
  return deps;
}

describe('prefilter (Stage 1 deterministic rules)', () => {
  it('blocks PII phone, email, UPI and HTML injection', () => {
    expect(builtinPrefilter('call me at +919876543210 now')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'pii_phone', action: 'BLOCK' })]),
    );
    expect(builtinPrefilter('email me at bob@example.com')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'pii_email', action: 'BLOCK' })]),
    );
    expect(builtinPrefilter('pay via UPI xyz@upi ok')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'pii_upi', action: 'BLOCK' })]),
    );
    expect(builtinPrefilter('<script>alert(1)</script>')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'html_injection', action: 'BLOCK' })]),
    );
  });

  it('flags spam: repeated text and excessive emoji', () => {
    expect(builtinPrefilter('great great great great great great')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'spam_repeated', action: 'FLAG' })]),
    );
    expect(builtinPrefilter('yay 🎉🎉🎉🎉🎉🎉🎉🎉')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'spam_emoji', action: 'FLAG' })]),
    );
  });

  it('blocklist: exact BLOCK and regex FLAG entries', async () => {
    const entries = [
      { id: 'a', pattern: 'buy followers', type: 'exact', reason: 'SPAM', action: 'BLOCK', enabled: true },
      { id: 'b', pattern: 'scam', type: 'regex', reason: 'PROFANITY', action: 'FLAG', enabled: true },
    ];
    expect(await blocklistPrefilter('BUY FOLLOWERS now', entries)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'BLOCK' })]),
    );
    expect(await blocklistPrefilter('this looks like a scam', entries)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'FLAG' })]),
    );
  });

  it('legacy invalid blocklist regex fails closed', async () => {
    const hits = await blocklistPrefilter('ordinary description', [
      { pattern: '(', type: 'regex', action: 'FLAG' },
    ]);
    expect(hits).toEqual([
      expect.objectContaining({
        rule: 'blocklist_invalid_regex',
        action: 'BLOCK',
        reason: 'MODERATION_REGEX_INVALID',
      }),
    ]);
  });

  it('policy: medical claims BLOCK, alcohol in non-alcohol category BLOCK', () => {
    expect(policyPrefilter('this juice cures diabetes naturally')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'medical_claim', action: 'BLOCK' })]),
    );
    expect(policyPrefilter('smooth vodka taste', 'Beverages')).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'alcohol_non_alcohol', action: 'BLOCK' })]),
    );
    expect(policyPrefilter('smooth vodka taste', 'Alcohol')).toEqual([]);
  });

  it('db rules: BLOCK/FLAG on match, disabled skipped, invalid regex fails closed', async () => {
    const rules: PolicyRuleView[] = [
      { id: '1', name: 'scam_words', pattern: 'lose weight fast', action: 'BLOCK', reason: 'CUSTOM_RULE', excludeCategories: [], enabled: true },
      { id: '2', name: 'vape_flag', pattern: 'vape', action: 'FLAG', reason: 'NICOTINE', excludeCategories: [], enabled: true },
      { id: '3', name: 'off', pattern: 'never', action: 'BLOCK', reason: 'X', excludeCategories: [], enabled: false },
      { id: '4', name: 'broken', pattern: '(', action: 'BLOCK', reason: 'X', excludeCategories: [], enabled: true },
    ];
    expect(await rulePrefilter('LOSE WEIGHT FAST today', undefined, rules)).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'scam_words', action: 'BLOCK', reason: 'CUSTOM_RULE' })]),
    );
    expect(await rulePrefilter('try my vape', 'Tobacco', rules)).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'vape_flag', action: 'FLAG' })]),
    );
    expect((await rulePrefilter('never gonna happen', undefined, rules)).map((hit) => hit.rule)).toEqual(['broken']);
    expect(await rulePrefilter('weird ( text', undefined, rules)).toEqual([
      expect.objectContaining({ rule: 'broken', action: 'BLOCK', reason: 'MODERATION_REGEX_INVALID' }),
    ]);
  });

  it('separates policy pattern limits from retryable worker capacity under load', async () => {
    const rules: PolicyRuleView[] = Array.from(
      { length: 129 },
      (_, index) => ({
        id: String(index),
        name: `rule_${index}`,
        pattern: 'safe',
        action: 'FLAG' as const,
        reason: null,
        excludeCategories: [],
        enabled: true,
      }),
    );
    expect(await rulePrefilter('ordinary text', undefined, rules)).toEqual([
      expect.objectContaining({
        rule: 'moderation_regex_guard',
        action: 'BLOCK',
        reason: 'MODERATION_REGEX_PATTERN_LIMIT',
      }),
    ]);

    const events: string[] = [];
    const deps = makeDeps({
      onRegexMetric: (metric) => events.push(metric.event),
    });
    await createRule(deps, {
      name: 'safe_capacity_rule',
      pattern: 'never-match-this',
      action: 'FLAG',
    });
    const results = await Promise.allSettled(
      Array.from({ length: 13 }, (_, index) =>
        moderateText(deps, {
          contentId: `capacity-${index}`,
          contentType: 'product_description',
          text: 'Fresh seasonal apples',
        }),
      ),
    );
    const rejected = results.filter((result) => result.status === 'rejected');
    const fulfilled = results.filter((result) => result.status === 'fulfilled');

    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({
        statusCode: 503,
        code: 'MODERATION_CAPACITY',
        headers: { 'Retry-After': '3' },
      }),
    });
    expect(fulfilled).toHaveLength(12);
    expect(deps.results.size).toBe(12);
    expect(deps.reviews.size).toBe(0);
    expect(events).toContain('capacity_rejected');
    expect(events).toContain('queue_admitted');
  });

  it('db rules: excludeCategories suppresses match', async () => {
    const rules: PolicyRuleView[] = [
      { id: '1', name: 'alcohol_words', pattern: 'vodka', action: 'BLOCK', reason: 'ALCOHOL', excludeCategories: ['alcohol', 'wine', 'beer', 'spirit'], enabled: true },
    ];
    expect(await rulePrefilter('smooth vodka taste', 'Alcohol', rules)).toEqual([]);
    expect(await rulePrefilter('smooth vodka taste', 'Beverages', rules)).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'alcohol_words', action: 'BLOCK' })]),
    );
  });

  it('decide: BLOCK beats FLAG beats ALLOW', () => {
    expect(decide([{ rule: 'a', action: 'FLAG', reason: 'X' }, { rule: 'b', action: 'BLOCK', reason: 'Y' }]).decision).toBe('BLOCK');
    expect(decide([{ rule: 'a', action: 'FLAG', reason: 'X' }]).decision).toBe('FLAG');
    expect(decide([]).decision).toBe('ALLOW');
  });
});

describe('moderation service', () => {
  it('ALLOW when clean, no review created', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'prod-1',
      contentType: 'product_description',
      text: 'Fresh organic tomatoes, farm picked',
    });
    expect(out.decision).toBe('ALLOW');
    expect(out.reviewId).toBeNull();
    expect(deps.reviews.size).toBe(0);
  });

  it('enforces bounded regex validation when service functions are called directly', async () => {
    const deps = makeDeps();

    await expect(
      createBlocklistEntry(deps, {
        pattern: '(',
        type: 'regex',
      }),
    ).rejects.toThrow('pattern is invalid or exceeds the moderation regex safety budget');
    expect(deps.blocklist.size).toBe(0);

    await expect(
      createRule(deps, {
        name: 'unsafe_rule',
        pattern: '(',
        action: 'BLOCK',
      }),
    ).rejects.toThrow('pattern is invalid or exceeds the moderation regex safety budget');
    expect(deps.rules.size).toBe(0);

    const created = await createRule(deps, {
      name: 'safe_rule',
      pattern: 'safe',
      action: 'BLOCK',
    });
    await expect(
      updateRule(deps, created.id, { pattern: '(' }),
    ).rejects.toThrow('pattern is invalid or exceeds the moderation regex safety budget');
    expect(deps.rules.get(created.id)?.pattern).toBe('safe');
  });

  it('rejects invalid admin patterns through the bounded validator', async () => {
    await expect(assertAdminRegexPatternSafe('(')).rejects.toThrow(
      'pattern is invalid or exceeds the moderation regex safety budget',
    );
    await expect(assertAdminRegexPatternSafe('lose weight')).resolves.toBeUndefined();

    const burst = await Promise.allSettled(
      Array.from({ length: 13 }, () => assertAdminRegexPatternSafe('safe')),
    );
    const capacityErrors = burst.filter((result) => result.status === 'rejected');
    const validated = burst.filter((result) => result.status === 'fulfilled');
    expect(capacityErrors).toHaveLength(1);
    expect(capacityErrors[0]).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({
        statusCode: 503,
        code: 'MODERATION_CAPACITY',
        headers: { 'Retry-After': '3' },
      }),
    });
    expect(validated).toHaveLength(12);
  });

  it('SLA scan escalates only overdue PENDING reviews', async () => {
    const now = new Date('2026-08-07T12:00:00Z');
    const deps = makeDeps({ now: () => now });
    const oldBlock = await moderateText(deps, {
      contentId: 'sla-old',
      contentType: 'product_description',
      text: 'call +919876543210', // BLOCK → P0
    });
    const freshBlock = await moderateText(deps, {
      contentId: 'sla-fresh',
      contentType: 'product_description',
      text: 'call +919876543211', // BLOCK → P0
    });
    // age the old review past P0 SLA (24h) by rewinding deps time for creation
    const oldReview = deps.reviews.get(oldBlock.reviewId as string) as ReviewRow;
    deps.reviews.set(oldReview.id, {
      ...oldReview,
      createdAt: new Date('2026-08-05T12:00:00Z'),
    });
    const freshReview = deps.reviews.get(freshBlock.reviewId as string) as ReviewRow;
    deps.reviews.set(freshReview.id, {
      ...freshReview,
      createdAt: new Date('2026-08-07T11:00:00Z'),
    });
    const escalated = await escalateOverdueReviews(deps);
    expect(escalated.map((r) => r.contentId)).toEqual(['sla-old']);
    expect(deps.reviews.get(oldReview.id)?.status).toBe('ESCALATED');
    expect(deps.reviews.get(freshReview.id)?.status).toBe('PENDING');
  });

  it('SLA scan honors olderThanMs override', async () => {
    const now = new Date('2026-08-07T12:00:00Z');
    const deps = makeDeps({ now: () => now });
    const out = await moderateText(deps, {
      contentId: 'sla-ov',
      contentType: 'menu_item',
      text: 'repeat repeat repeat spammy emoji \u{1F600}\u{1F600}\u{1F600}', // FLAG → P2
    });
    expect(out.decision).toBe('FLAG');
    const escalated = await escalateOverdueReviews(deps, { olderThanMs: 1 });
    expect(escalated.map((r) => r.contentId)).toEqual(['sla-ov']);
  });

  it('db rule BLOCKs via moderateText and service CRUD round-trip', async () => {
    const deps = makeDeps();
    const created = await createRule(deps, {
      name: 'scam_words',
      pattern: 'lose weight fast',
      action: 'BLOCK',
      reason: 'CUSTOM_RULE',
    });
    const out = await moderateText(deps, {
      contentId: 'prod-rule-1',
      contentType: 'product_description',
      text: 'Lose weight fast with our pill',
    });
    expect(out.decision).toBe('BLOCK');
    expect(out.rule).toBe('scam_words');
    expect(await listAllRules(deps)).toHaveLength(1);
    const disabled = await updateRule(deps, created.id, { enabled: false });
    expect(disabled.enabled).toBe(false);
    const after = await moderateText(deps, {
      contentId: 'prod-rule-2',
      contentType: 'product_description',
      text: 'Lose weight fast with our pill',
    });
    expect(after.decision).toBe('ALLOW');
    await deleteRule(deps, created.id);
    expect(await listAllRules(deps)).toHaveLength(0);
  });

  it('BLOCK on PII with P0 review for appeal', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'prod-2',
      contentType: 'product_description',
      text: 'delivered fast, call +919876543210',
    });
    expect(out.decision).toBe('BLOCK');
    expect(out.rule).toBe('pii_phone');
    expect(out.reviewId).not.toBeNull();
    const review = deps.reviews.get(out.reviewId as string);
    expect(review?.priority).toBe('P0');
    expect(review?.status).toBe('PENDING');
  });

  it('FLAG on spam with P2 review', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'rev-1',
      contentType: 'review',
      text: 'great great great great great great',
    });
    expect(out.decision).toBe('FLAG');
    const review = deps.reviews.get(out.reviewId as string);
    expect(review?.priority).toBe('P2');
  });

  it('DB blocklist drives BLOCK on exact match', async () => {
    const deps = makeDeps();
    await createBlocklistEntry(deps, { pattern: 'discount pills', type: 'exact' });
    const out = await moderateText(deps, {
      contentId: 'prod-3',
      contentType: 'product_description',
      text: 'buy DISCOUNT PILLS here',
    });
    expect(out.decision).toBe('BLOCK');
  });

  it('review APPROVE overrules result to ALLOW', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'prod-4',
      contentType: 'product_description',
      text: 'call +919876543210 for deals',
    });
    expect(out.decision).toBe('BLOCK');
    const review = await reviewQueueItem(deps, out.reviewId as string, 'APPROVE', 'admin-1');
    expect(review.status).toBe('APPROVED');
    const result = deps.results.get('res-1');
    expect(result?.decision).toBe('ALLOW');
  });

  it('rejects a second reviewer action after the review is decided', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'review-race-1',
      contentType: 'product_description',
      text: 'call +919876543210 for deals',
    });
    const approved = await reviewQueueItem(deps, out.reviewId as string, 'APPROVE', 'admin-1');
    expect(approved.status).toBe('APPROVED');

    await expect(reviewQueueItem(deps, out.reviewId as string, 'REJECT', 'admin-2'))
      .rejects.toMatchObject({
        code: 'CONFLICT',
        details: expect.objectContaining({ code: 'MODERATION_REVIEW_NOT_PENDING' }),
      });
    expect(deps.reviews.get(out.reviewId as string)?.status).toBe('APPROVED');
    expect(deps.results.get('res-1')?.decision).toBe('ALLOW');
  });

  it('rolls back the review approval when the moderation result write fails', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'review-rollback-1',
      contentType: 'product_description',
      text: 'call +919876543211 for deals',
    });
    deps.prisma!.moderationResult.upsert = async () => {
      throw new Error('result store unavailable');
    };

    await expect(reviewQueueItem(deps, out.reviewId as string, 'APPROVE', 'admin-1'))
      .rejects.toThrow('result store unavailable');
    expect(deps.reviews.get(out.reviewId as string)?.status).toBe('PENDING');
    expect(deps.results.get('res-1')?.decision).toBe('BLOCK');
  });

  it('does not let a stale SLA scan overwrite a concurrent reviewer decision', async () => {
    const now = new Date('2026-08-07T12:00:00Z');
    const deps = makeDeps({ now: () => now });
    const out = await moderateText(deps, {
      contentId: 'sla-race-1',
      contentType: 'product_description',
      text: 'call +919876543212',
    });
    const row = deps.reviews.get(out.reviewId as string) as ReviewRow;
    deps.reviews.set(row.id, { ...row, createdAt: new Date('2026-08-05T12:00:00Z') });

    // Model a reviewer winning between the SLA scan's read and conditional write.
    deps.prisma!.moderationReview.updateMany = async () => {
      const current = deps.reviews.get(row.id) as ReviewRow;
      deps.reviews.set(row.id, { ...current, status: 'APPROVED', reviewedBy: 'admin-1' });
      return { count: 0 };
    };

    await expect(escalateOverdueReviews(deps)).resolves.toEqual([]);
    expect(deps.reviews.get(row.id)?.status).toBe('APPROVED');
  });

  it('review ESCALATE marks escalatedAt', async () => {
    const deps = makeDeps();
    const out = await moderateText(deps, {
      contentId: 'prod-5',
      contentType: 'product_description',
      text: 'yay 🎉🎉🎉🎉🎉🎉🎉🎉',
    });
    const review = await reviewQueueItem(deps, out.reviewId as string, 'ESCALATE');
    expect(review.status).toBe('ESCALATED');
    expect(review.escalatedAt).not.toBeNull();
  });

  it('queue lists by status', async () => {
    const deps = makeDeps();
    await moderateText(deps, {
      contentId: 'a1',
      contentType: 'review',
      text: 'call +919876543210',
    });
    await moderateText(deps, {
      contentId: 'a2',
      contentType: 'review',
      text: 'great great great great great great',
    });
    const pending = await listReviews(deps, 'PENDING');
    expect(pending.length).toBe(2);
    const approved = await listReviews(deps, 'APPROVED');
    expect(approved.length).toBe(0);
  });

  it('deleteBlocklistEntry removes entry', async () => {
    const deps = makeDeps();
    const entry = await createBlocklistEntry(deps, { pattern: 'banana spam', type: 'exact' });
    await deleteBlocklistEntry(deps, entry.id);
    expect(deps.blocklist.size).toBe(0);
  });

  it('moderateText classifies and persists scores into ModerationResult, llm on review only', async () => {
    const deps = makeDeps({
      llm: async () => JSON.stringify({ intent: 'spam', severity: 'high', summary: 'repeated spam' }),
    });
    const out = await moderateText(deps, {
      contentId: 'cls-1',
      contentType: 'review',
      text: 'great great great great great great buy cheap now',
    });
    expect(out.decision).toBe('FLAG');
    expect(out.classes.spam).toBeGreaterThanOrEqual(0.5);
    expect(deps.results.get('res-1')?.scores).toEqual(out.classes);
    expect(out.llm).toEqual({ intent: 'spam', severity: 'high', summary: 'repeated spam' });

    const clean = await moderateText(deps, {
      contentId: 'cls-2',
      contentType: 'review',
      text: 'Fresh organic tomatoes, farm picked',
    });
    expect(clean.decision).toBe('ALLOW');
    expect(clean.llm).toBeUndefined();
    expect(deps.results.get('res-2')?.scores).toEqual(clean.classes);
  });
});

describe('reply suggestion drafts', () => {
  it('llm seam returns parsed drafts in order', async () => {
    const drafts = await suggestReplyDrafts('my order is late', {
      llm: async () => JSON.stringify(['Ack, checking now.', 'Please share order ID.', 'Escalating to senior team.']),
    });
    expect(drafts).toEqual(['Ack, checking now.', 'Please share order ID.', 'Escalating to senior team.']);
  });

  it('llm garbage falls back to exactly 3 non-empty drafts', async () => {
    const deps = { llm: async () => 'sorry, no json here' };
    const drafts = await suggestReplyDrafts('my order is late', deps);
    expect(drafts).toHaveLength(3);
    for (const d of drafts) expect(d.trim().length).toBeGreaterThan(0);
  });

  it('no llm seam returns exactly 3 fallback drafts', async () => {
    const drafts = await suggestReplyDrafts('my order is late');
    expect(drafts).toHaveLength(3);
    for (const d of drafts) expect(d).toContain('my order is late');
  });

  it('missing text throws 400-style error', () => {
    let err: unknown;
    try {
      parseReplySuggestions({});
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });
  });
});

describe('classifyForReview (ticket routing wired)', () => {
  it('returns deterministic classes + ticket routing without a seam', async () => {
    const out = await classifyForReview('I want a refund for my order');
    expect(out.classes.spam).toBe(0);
    expect(out.ticket?.intent).toBe('refund');
    expect(out.llm).toBeUndefined();
  });

  it('surfaces LLM ticket intent through the seam', async () => {
    const out = await classifyForReview('my wallet was charged twice', {
      llm: async () => '{"intent": "payment", "summary": "double charge"}',
    });
    expect(out.ticket).toEqual({ intent: 'payment', summary: 'double charge' });
  });

  it('falls back to deterministic ticket routing when the seam fails', async () => {
    const out = await classifyForReview('never got my delivery', {
      llm: async () => {
        throw new Error('llm down');
      },
    });
    expect(out.ticket?.intent).toBe('delivery');
  });
});
