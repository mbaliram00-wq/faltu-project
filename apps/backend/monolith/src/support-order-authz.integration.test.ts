/**
 * #427 — linked-order authorization for support cases.
 *
 * Runs against the guarded disposable integration database and the integration
 * monolith started by scripts/setup-integration.ts. Synthetic users, store,
 * orders and assignment rows only; the disposable database is dropped by the
 * harness on teardown.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@faltu/db';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';

interface ApiResult {
  status: number;
  body: any;
}

async function api(path: string, token?: string, init?: RequestInit): Promise<ApiResult> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function login(userId: string): Promise<string> {
  const res = await api('/auth/dev-login', undefined, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.token as string;
}

const ids = {
  buyerA: randomUUID(),
  buyerB: randomUUID(),
  riderAssigned: randomUUID(),
  riderUnassigned: randomUUID(),
  riderSameStore: randomUUID(),
  support: randomUUID(),
  admin: randomUUID(),
  store: randomUUID(),
  order: randomUUID(),
};

const tokens: Record<string, string> = {};
let legacyCaseId = '';
let assignedRiderCaseId = '';

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('integration monolith did not become healthy');
}

async function createBuyerCase(token: string, orderId?: string): Promise<ApiResult> {
  return api('/support', token, {
    method: 'POST',
    body: JSON.stringify({
      subject: 'Missing item',
      message: 'Milk carton missing from the bag',
      ...(orderId ? { orderId } : {}),
    }),
  });
}

describe('support linked-order authorization (#427)', () => {
  beforeAll(async () => {
    assertIsolatedTestDatabase({
      testUrl: process.env['TEST_DATABASE_URL'],
      devUrl: process.env['DEV_DATABASE_URL'],
      nodeEnv: process.env['NODE_ENV'],
    });
    if (
      process.env['DATABASE_URL'] !== process.env['TEST_DATABASE_URL'] ||
      !process.env['API_URL'] ||
      BASE !== process.env['API_URL']
    ) {
      throw new Error('support authorization suite requires the isolated integration runtime');
    }
    await waitForServer();

    await prisma.user.createMany({
      data: [
        { id: ids.buyerA, role: 'buyer', name: 'Buyer A' },
        { id: ids.buyerB, role: 'buyer', name: 'Buyer B' },
        { id: ids.riderAssigned, role: 'rider', name: 'Rider Assigned' },
        { id: ids.riderUnassigned, role: 'rider', name: 'Rider Unassigned' },
        { id: ids.riderSameStore, role: 'rider', name: 'Rider Same Store' },
        { id: ids.support, role: 'support', name: 'Support Agent' },
        { id: ids.admin, role: 'admin', name: 'Admin' },
      ],
    });
    await prisma.store.create({
      data: { id: ids.store, name: '#427 synthetic store' },
    });
    await prisma.staff.createMany({
      data: [
        { storeId: ids.store, userId: ids.riderAssigned, name: 'Rider Assigned', role: 'rider' },
        { storeId: ids.store, userId: ids.riderUnassigned, name: 'Rider Unassigned', role: 'rider' },
        { storeId: ids.store, userId: ids.riderSameStore, name: 'Rider Same Store', role: 'rider' },
      ],
    });
    await prisma.order.create({
      data: {
        id: ids.order,
        buyerId: ids.buyerA,
        storeId: ids.store,
        status: 'CREATED',
        totalPaisa: 4500,
        paymentMethod: 'COD',
        codDuePaisa: 4500,
        codStatus: 'UNPAID',
      },
    });
    await prisma.dispatchAssignment.create({
      data: { orderId: ids.order, riderId: ids.riderAssigned },
    });
    await prisma.orderEvent.create({
      data: {
        orderId: ids.order,
        fromStatus: 'CREATED',
        toStatus: 'STORE_ACCEPTED',
        actorId: 'system',
      },
    });

    // A link persisted before creation-time validation existed: buyer B's case
    // points at buyer A's order.
    const legacy = await prisma.supportCase.create({
      data: {
        buyerId: ids.buyerB,
        orderId: ids.order,
        subject: 'Pre-existing bad link',
        messages: {
          create: { authorId: ids.buyerB, authorRole: 'buyer', body: 'Legacy case message' },
        },
      },
    });
    legacyCaseId = legacy.id;

    tokens['buyerA'] = await login(ids.buyerA);
    tokens['buyerB'] = await login(ids.buyerB);
    tokens['rider1'] = await login(ids.riderAssigned);
    tokens['rider2'] = await login(ids.riderUnassigned);
    tokens['rider3'] = await login(ids.riderSameStore);
    tokens['support'] = await login(ids.support);
    tokens['admin'] = await login(ids.admin);
  });

  it('refuses buyer B linking buyer A’s order without creating a case', async () => {
    const res = await createBuyerCase(tokens['buyerB']!, ids.order);
    expect(res.status).toBe(403);
    const count = await prisma.supportCase.count({ where: { buyerId: ids.buyerB, subject: 'Missing item' } });
    expect(count).toBe(0);
  });

  it('returns the same non-disclosing refusal for an unknown order', async () => {
    const foreign = await createBuyerCase(tokens['buyerB']!, ids.order);
    const unknown = await createBuyerCase(tokens['buyerB']!, randomUUID());
    expect(unknown.status).toBe(403);
    expect(unknown.body).toEqual(foreign.body);
    const count = await prisma.supportCase.count({ where: { buyerId: ids.buyerB, subject: 'Missing item' } });
    expect(count).toBe(0);
  });

  it('lets buyer A link their own order', async () => {
    const res = await createBuyerCase(tokens['buyerA']!, ids.order);
    expect(res.status).toBe(201);
    expect(res.body.orderId).toBe(ids.order);
    expect(res.body.buyerId).toBe(ids.buyerA);
  });

  it('denies an unassigned rider even when staffed at the same store', async () => {
    const res = await createBuyerCase(tokens['rider2']!, ids.order);
    expect(res.status).toBe(403);
    const sameStore = await createBuyerCase(tokens['rider3']!, ids.order);
    expect(sameStore.status).toBe(403);
    expect(sameStore.body).toEqual(res.body);
  });

  it('lets the currently assigned rider link the order', async () => {
    const res = await createBuyerCase(tokens['rider1']!, ids.order);
    expect(res.status).toBe(201);
    expect(res.body.riderId).toBe(ids.riderAssigned);
    assignedRiderCaseId = res.body.id;
  });

  it('stops disclosing order events after the rider is reassigned', async () => {
    await prisma.dispatchAssignment.update({
      where: { orderId: ids.order },
      data: { riderId: ids.riderUnassigned },
    });

    const timeline = await api(`/support/${assignedRiderCaseId}/timeline`, tokens['rider1']);
    expect(timeline.status).toBe(200);
    expect(timeline.body.orderId).toBe(ids.order);
    expect(timeline.body.entries.map((entry: { kind: string }) => entry.kind)).toEqual(['case']);

    const newlyAssigned = await createBuyerCase(tokens['rider2']!, ids.order);
    expect(newlyAssigned.status).toBe(201);
  });

  it('hides order events from a pre-existing unauthorized link, but keeps the case', async () => {
    const timeline = await api(`/support/${legacyCaseId}/timeline`, tokens['buyerB']);
    expect(timeline.status).toBe(200);
    expect(timeline.body.orderId).toBe(ids.order);
    expect(timeline.body.entries.map((entry: { kind: string }) => entry.kind)).toEqual(['case']);
    expect(timeline.body.entries[0].note).toBe('Legacy case message');
  });

  it('keeps authorized ops visibility of the linked order trail', async () => {
    const support = await api(`/support/${legacyCaseId}/timeline`, tokens['support']);
    expect(support.status).toBe(200);
    const labels = support.body.entries.map((entry: { label: string }) => entry.label);
    expect(labels).toContain('buyer');
    expect(labels).toContain('STORE_ACCEPTED');

    const admin = await api(`/support/${legacyCaseId}/timeline`, tokens['admin']);
    expect(admin.status).toBe(200);
    expect(admin.body.entries.some((entry: { kind: string }) => entry.kind === 'order')).toBe(true);
  });

  it('keeps unlinked support cases working', async () => {
    const created = await createBuyerCase(tokens['buyerB']!);
    expect(created.status).toBe(201);
    expect(created.body.orderId).toBeNull();

    const timeline = await api(`/support/${created.body.id}/timeline`, tokens['buyerB']);
    expect(timeline.status).toBe(200);
    expect(timeline.body.entries.map((entry: { kind: string }) => entry.kind)).toEqual(['case']);
  });

  it('rejects a revoked session on timeline reads', async () => {
    const logout = await api('/auth/logout', tokens['buyerB'], { method: 'POST', body: '{}' });
    expect(logout.status).toBe(200);

    const timeline = await api(`/support/${legacyCaseId}/timeline`, tokens['buyerB']);
    expect(timeline.status).toBe(401);
  });
});
