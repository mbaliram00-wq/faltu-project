import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCase, getCase, listCases, replyToCase, updateCase } from './service.js';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  supportCase: {
    create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(),
  },
  supportCaseMessage: { create: vi.fn(), findFirst: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('@faltu/db', () => ({ prisma: db }));

const input = {
  viewer: { role: 'buyer', id: 'customer' },
  buyerId: 'customer', subject: 'Missing item', message: 'Milk missing', idempotencyKey: 'retry-1',
};
const reply = {
  authorId: 'customer', authorRole: 'buyer' as const, body: 'Found it', idempotencyKey: 'retry-1',
};
const deps = { classify: async () => ({ intent: 'other' as const }) };
const cases: Row[] = [];
const messages: Row[] = [];
const find = (rows: Row[]) => async ({ where }: { where: Row }) =>
  rows.find((row) => Object.entries(where).every(([k, v]) => (row[k] ?? null) === v)) ?? null;

beforeEach(() => {
  vi.resetAllMocks();
  cases.length = messages.length = 0;
  db.supportCase.create.mockImplementation(async ({ data }) => {
    const row = { id: 'case-' + cases.length, status: 'OPEN', ...data };
    cases.push(row);
    return row;
  });
  db.supportCaseMessage.create.mockImplementation(async ({ data }) => {
    const row = { id: 'message-' + messages.length, ...data };
    messages.push(row);
    return row;
  });
  db.supportCase.findFirst.mockImplementation(find(cases));
  db.supportCase.findUnique.mockImplementation(find(cases));
  db.supportCaseMessage.findFirst.mockImplementation(find(messages));

  // Two reads can both observe a miss. Only an actual advisory lock taken
  // inside the transaction queues the second reader until the first commits.
  const locks = new Map<string, Promise<void>>();
  db.$transaction.mockImplementation(async (work) => {
    let release: (() => void) | undefined;
    async function $queryRaw(sql: TemplateStringsArray, key: string) {
      expect(sql.join('')).toContain('pg_advisory_xact_lock');
      const prior = locks.get(key);
      locks.set(key, new Promise<void>((resolve) => { release = resolve; }));
      await prior;
      return [];
    }
    try {
      return await work({ ...db, $queryRaw });
    } finally {
      release?.();
    }
  });
});

describe('support operation retries', () => {
  it.each(['buyer', 'rider'])('serializes simultaneous %s creates and replays the winner', async (role) => {
    const request = {
      ...input,
      viewer: role === 'buyer'
        ? { role: 'buyer', id: 'customer' }
        : { role: 'rider', id: 'customer' },
      buyerId: role === 'buyer' ? 'customer' : undefined,
      riderId: role === 'rider' ? 'customer' : undefined,
    };
    const results = await Promise.all([createCase(request, deps), createCase(request, deps)]);
    expect(cases).toHaveLength(1);
    expect(messages).toHaveLength(1);
    expect(results[1]).toEqual(results[0]);
    expect(JSON.stringify(results)).not.toContain('idempotency');
    expect(cases[0]?.idempotencyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(messages[0]?.idempotencyKey).toBeUndefined();
    await expect(createCase({ ...request, message: 'Changed text' }, deps))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(messages).toHaveLength(1);
  });

  it('keeps distinct actors and operations independent even for the same text', async () => {
    await createCase(input, deps);
    await createCase({ ...input, idempotencyKey: 'retry-2' }, deps);
    await createCase({ ...input, viewer: { role: 'buyer', id: 'customer2' }, buyerId: 'customer2' }, deps);
    await createCase({
      ...input, viewer: { role: 'rider', id: 'customer' }, buyerId: undefined, riderId: 'customer',
    }, deps);
    expect(cases).toHaveLength(4);
    expect(messages).toHaveLength(4);
  });

  it('serializes replies, checks ownership before replay and allows only retries after closure', async () => {
    const { id } = await createCase(input, deps);
    const results = await Promise.all([replyToCase(id, reply), replyToCase(id, reply)]);
    expect(results[0]).toEqual(results[1]);
    expect(messages).toHaveLength(2);
    expect(messages[1]?.idempotencyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(results)).not.toContain('idempotency');
    await replyToCase(id, { ...reply, idempotencyKey: 'retry-2' });
    cases[0]!.status = 'CLOSED';
    await expect(replyToCase(id, reply)).resolves.toEqual(results[0]);
    await expect(replyToCase(id, { ...reply, body: 'changed' })).rejects.toMatchObject({ statusCode: 409 });
    await expect(replyToCase(id, { ...reply, idempotencyKey: 'new' })).rejects.toThrow(/closed/);
    cases[0]!.buyerId = 'another';
    await expect(replyToCase(id, reply)).rejects.toMatchObject({ statusCode: 403 });
    expect(messages).toHaveLength(3);
  });

  it('replays legacy fingerprints without exposing them on any case or message response', async () => {
    const { buyerId, subject, message, idempotencyKey } = input;
    const row = {
      id: 'c1', buyerId, status: 'OPEN', idempotencyKey,
      idempotencyHash: JSON.stringify({ subject, message, orderId: null }),
    };
    const msg = {
      id: 'm1', caseId: 'c1', ...reply, idempotencyHash: JSON.stringify({ body: reply.body }),
    };
    cases.push(row);
    messages.push(msg);
    const full = { ...row, messages: [msg] };
    db.supportCase.findMany.mockResolvedValue([full]);
    db.supportCase.findUnique.mockResolvedValue(full);
    db.supportCase.update.mockResolvedValue(row);
    const responses = [
      await createCase(input, deps), await replyToCase('c1', reply),
      await getCase('c1'), await listCases({ buyerId }),
      await updateCase('c1', { agentId: 'support', status: 'OPEN' }),
    ];
    expect(JSON.stringify(responses)).not.toContain('idempotency');
    expect(db.supportCase.create).not.toHaveBeenCalled();
    expect(db.supportCaseMessage.create).not.toHaveBeenCalled();
  });
});

it('reads a committed concurrent winner outside the failed create transaction', async () => {
  const first = await createCase(input, deps);
  db.$transaction.mockRejectedValueOnce({ code: 'P2002' });
  await expect(createCase(input, deps)).resolves.toEqual(first);
  db.$transaction.mockRejectedValueOnce({ code: 'P2002' });
  await expect(createCase({ ...input, message: 'not identical' }, deps)).rejects.toMatchObject({ statusCode: 409 });
  db.$transaction.mockRejectedValueOnce({ code: 'P2002' });
  await expect(createCase({
    ...input, viewer: { role: 'buyer', id: 'different' }, buyerId: 'different',
  }, deps)).rejects.toMatchObject({ code: 'P2002' });
});
