import { describe, it, expect } from 'vitest';
import {
  moderateText,
  createBlocklistEntry,
  deleteBlocklistEntry,
  listReviews,
  reviewQueueItem,
} from './service.js';
import type { ModerationServiceDeps } from './service.js';
import {
  builtinPrefilter,
  blocklistPrefilter,
  policyPrefilter,
  decide,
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
  reviewerId: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

function makeDeps(overrides: Partial<ModerationServiceDeps> = {}): ModerationServiceDeps & {
  blocklist: Map<string, { id: string; pattern: string; type: string; reason: string | null; action: string; enabled: boolean }>;
  reviews: Map<string, ReviewRow>;
  results: Map<string, ResultRow>;
} {
  const blocklist = new Map<
    string,
    { id: string; pattern: string; type: string; reason: string | null; action: string; enabled: boolean }
  >();
  const reviews = new Map<string, ReviewRow>();
  const results = new Map<string, ResultRow>();
  const deps: ModerationServiceDeps & {
    blocklist: typeof blocklist;
    reviews: typeof reviews;
    results: typeof results;
  } = {
    blocklist,
    reviews,
    results,
    prisma: {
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
      },
    },
    ...overrides,
  };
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

  it('blocklist: exact BLOCK and regex FLAG entries', () => {
    const entries = [
      { id: 'a', pattern: 'buy followers', type: 'exact', reason: 'SPAM', action: 'BLOCK', enabled: true },
      { id: 'b', pattern: 'scam', type: 'exact', reason: 'PROFANITY', action: 'FLAG', enabled: true },
    ];
    expect(blocklistPrefilter('BUY FOLLOWERS now', entries)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'BLOCK' })]),
    );
    expect(blocklistPrefilter('this looks like a scam', entries)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'FLAG' })]),
    );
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
});
