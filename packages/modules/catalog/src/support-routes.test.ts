import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { beforeEach, expect, it, vi } from 'vitest';
import { createCatalogRoutes } from './routes.js';

const db = vi.hoisted(() => ({
  store: { findUnique: vi.fn() },
  staff: { findFirst: vi.fn() },
  supportCase: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  supportCaseMessage: { create: vi.fn(), findFirst: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
}));
vi.mock('@faltu/db', () => ({ prisma: db }));

const storeId = '22222222-2222-4222-8222-222222222222';
const caseId = '44444444-4444-4444-8444-444444444444';
const path = '/stores/' + storeId + '/support-cases';
const replies = path + '/' + caseId + '/messages';
const payload = { subject: 'Menu', message: 'Please check', idempotencyKey: 'retry-1' };
const partner = { role: 'partner', sub: 'owner' };
const manager = { role: 'manager', sub: 'manager' };
const router = createCatalogRoutes();

function post(url: string, body: unknown, user: typeof partner | null = partner) {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    let status = 200;
    const req = { method: 'POST', url, body, user, headers: {} } as unknown as Request;
    const res = {
      status(code: number) { status = code; return this; },
      json(data: unknown) { resolve({ status, data }); },
    } as Response;
    router(req, res, (error) => reject(error ?? new Error('Unknown support route')));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  db.store.findUnique.mockResolvedValue({ partnerId: partner.sub });
  db.staff.findFirst.mockResolvedValue({ id: 'assignment' });
  db.$transaction.mockImplementation(async (work) => work(db));
  db.supportCase.findFirst.mockResolvedValue(null);
  db.supportCase.create.mockImplementation(async ({ data }) => ({
    ...data, id: caseId, messages: data.messages ? [data.messages.create] : [],
  }));
  db.supportCase.findUnique.mockResolvedValue({ id: caseId, storeId, status: 'OPEN', messages: [] });
  db.supportCaseMessage.create.mockImplementation(async ({ data }) => ({ id: 'msg', ...data }));
});

it('separates merchant actors, never assigns the create key to the first message and rechecks access', async () => {
  const result = await post(path, payload);
  expect(result.status).toBe(201);
  expect(JSON.stringify(result.data)).not.toContain('idempotency');
  const created = db.supportCase.create.mock.calls[0]![0].data;
  expect(created.messages.create.idempotencyKey).toBeUndefined();
  expect(created.messages.create.idempotencyHash).toBeUndefined();
  const row = { ...created, id: caseId, messages: [created.messages.create] };
  db.supportCase.findFirst.mockImplementation(async ({ where }) =>
    where.idempotencyKey === created.idempotencyKey ? row : null);
  expect(await post(path, { ...payload, message: ' Please check ' })).toEqual({ ...result, status: 200 });
  await expect(post(path, { ...payload, message: 'Changed' })).rejects.toMatchObject({ statusCode: 409 });
  expect((await post(path, payload, manager)).status).toBe(201);
  expect(db.supportCase.create.mock.calls[1]![0].data.idempotencyKey).not.toBe(created.idempotencyKey);
  db.store.findUnique.mockResolvedValue(null);
  await expect(post(path, payload)).rejects.toMatchObject({ statusCode: 403 });
  expect((await post(path, payload, null)).status).toBe(401);
  expect(db.supportCase.create).toHaveBeenCalledTimes(2);
});

it('recovers a legacy case by first author and keeps its initial message out of the reply namespace', async () => {
  const { subject, message, idempotencyKey } = payload;
  const idempotencyHash = createHash('sha256').update(JSON.stringify({ subject, message })).digest('hex');
  const first = { authorId: partner.sub, body: message, idempotencyKey, idempotencyHash };
  const row = { storeId, id: caseId, status: 'OPEN', subject, messages: [first], idempotencyKey, idempotencyHash };
  db.supportCase.findFirst.mockImplementation(async ({ where }) =>
    where.idempotencyKey === idempotencyKey ? row : null);
  db.supportCase.findUnique.mockResolvedValue(row);
  db.supportCaseMessage.findFirst.mockResolvedValue(first);
  expect((await post(path, payload)).status).toBe(200);
  expect((await post(path, payload, manager)).status).toBe(201);
  const result = await post(replies, { message, idempotencyKey });
  expect(result.status).toBe(201);
  expect(JSON.stringify(result.data)).not.toContain('idempotency');
  expect(db.supportCaseMessage.create.mock.calls[0]![0].data.idempotencyKey).not.toBe(idempotencyKey);
});

it('replays an acknowledged reply after closure, without permitting new writes or tenant mismatch', async () => {
  const reply = { body: 'Checking now', idempotencyKey: 'reply-1' };
  expect((await post(replies, reply)).status).toBe(201);
  const stored = db.supportCaseMessage.create.mock.calls[0]![0].data;
  const row = { id: caseId, storeId, status: 'CLOSED', messages: [stored] };
  db.supportCase.findUnique.mockResolvedValue(row);
  db.supportCaseMessage.findFirst.mockImplementation(async ({ where }) =>
    where.idempotencyKey === stored.idempotencyKey ? stored : null);
  expect((await post(replies, reply)).status).toBe(200);
  await expect(post(replies, { ...reply, body: 'Changed' })).rejects.toMatchObject({ statusCode: 409 });
  await expect(post(replies, { ...reply, idempotencyKey: 'reply-2' })).rejects.toMatchObject({ statusCode: 409 });
  db.supportCase.findUnique.mockResolvedValue({ ...row, storeId: null });
  await expect(post(replies, reply, { role: 'admin', sub: 'admin' })).rejects.toMatchObject({ statusCode: 403 });
  expect(db.supportCaseMessage.create).toHaveBeenCalledTimes(1);
});
