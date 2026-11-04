import { createHmac, randomBytes } from 'node:crypto';
import { notFound } from '@faltu/utils/error';
import { assertPublicResolvedHost } from './url-guard.js';

/** Consecutive failures before a webhook is auto-disabled (1 initial + 4 retries). */
export const WEBHOOK_MAX_FAILURES = 5;
/** Exponential backoff base: 2s, 4s, 8s, 16s (cap 60s). */
export const WEBHOOK_RETRY_BASE_MS = 2_000;
export const WEBHOOK_RETRY_CAP_MS = 60_000;

/** Delay before retry `attempt` (1 = first retry). */
export function nextWebhookRetryDelayMs(attempt: number): number {
  if (attempt < 1) return 0;
  return Math.min(WEBHOOK_RETRY_CAP_MS, WEBHOOK_RETRY_BASE_MS * 2 ** (attempt - 1));
}

/** True once consecutive failures reach the disable threshold. */
export function shouldDisableWebhook(failureCount: number): boolean {
  return failureCount >= WEBHOOK_MAX_FAILURES;
}

/**
 * HMAC-SHA256 signing header for outbound deliveries. Format `sha256=<hex>`
 * matches the inbound verifier contract in WEBHOOKS_REFERENCE.md §4.
 */
export function signPartnerWebhook(secret: string, body: string | Buffer): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export interface PartnerWebhookRow {
  id: string;
  storeId: string;
  url: string;
  secret: string;
  enabled: boolean;
  failureCount: number;
  lastFailureAt?: Date | null;
  lastSuccessAt?: Date | null;
  disabledAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface WebhookServiceDeps {
  prisma?: {
    partnerWebhook: {
      create: unknown;
      findMany: unknown;
      findUnique: unknown;
      update: unknown;
      delete: unknown;
    };
    webhookDelivery: {
      create: unknown;
      findMany: unknown;
      update: unknown;
      updateMany: unknown;
    };
  };
  /** POST sender — global fetch in monolith, mock in tests. */
  post?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
    ok: boolean;
    status?: number;
  }>;
  /** DNS resolver for the delivery-time SSRF re-check (mock in tests). */
  lookupHost?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  /** SSRF guard bypass — monolith enables only in non-production. */
  allowPrivateHosts?: boolean;
  now?: () => Date;
}

export interface CreateWebhookInput {
  storeId: string;
  url: string;
  secret?: string;
}

export interface UpdateWebhookInput {
  enabled?: boolean;
  url?: string;
  secret?: string;
}

export interface WebhookView {
  id: string;
  storeId: string;
  url: string;
  enabled: boolean;
  failureCount: number;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function store(deps: WebhookServiceDeps) {
  if (!deps.prisma) throw new Error('webhook service requires prisma deps');
  const p = deps.prisma;
  return {
    create: p.partnerWebhook.create as (args: { data: Record<string, unknown> }) => Promise<unknown>,
    findMany: p.partnerWebhook.findMany as (args?: Record<string, unknown>) => Promise<unknown>,
    findUnique: p.partnerWebhook.findUnique as (args: { where: { id: string } }) => Promise<unknown>,
    update: p.partnerWebhook.update as (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<unknown>,
    delete: p.partnerWebhook.delete as (args: { where: { id: string } }) => Promise<unknown>,
  };
}

function toView(row: PartnerWebhookRow): WebhookView {
  return {
    id: row.id,
    storeId: row.storeId,
    url: row.url,
    enabled: row.enabled,
    failureCount: row.failureCount,
    lastFailureAt: row.lastFailureAt ? new Date(row.lastFailureAt).toISOString() : null,
    lastSuccessAt: row.lastSuccessAt ? new Date(row.lastSuccessAt).toISOString() : null,
    disabledAt: row.disabledAt ? new Date(row.disabledAt).toISOString() : null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : '',
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : '',
  };
}

/** Secret returned to the caller exactly once at creation — never readable again. */
export async function createWebhook(
  deps: WebhookServiceDeps,
  input: CreateWebhookInput,
): Promise<WebhookView & { secret: string }> {
  const db = store(deps);
  const secret = input.secret ?? randomBytes(32).toString('hex');
  const row = (await db.create({
    data: { storeId: input.storeId, url: input.url, secret },
  })) as unknown as PartnerWebhookRow;
  return { ...toView(row), secret };
}

export async function listWebhooks(
  deps: WebhookServiceDeps,
  storeId?: string,
): Promise<WebhookView[]> {
  const db = store(deps);
  const rows = (await db.findMany({
    where: storeId ? { storeId } : {},
    orderBy: { createdAt: 'asc' },
  })) as unknown as PartnerWebhookRow[];
  return rows.map(toView);
}

export async function updateWebhook(
  deps: WebhookServiceDeps,
  id: string,
  patch: UpdateWebhookInput,
): Promise<WebhookView> {
  const db = store(deps);
  const existing = (await db.findUnique({
    where: { id },
  })) as unknown as PartnerWebhookRow | null;
  if (!existing) throw notFound('Webhook');
  const data: Record<string, unknown> = {};
  if (patch.url !== undefined) data.url = patch.url;
  if (patch.secret !== undefined) data.secret = patch.secret;
  if (patch.enabled === true) {
    // Re-enabling resets the failure streak and clears the disabled flag.
    data.enabled = true;
    data.failureCount = 0;
    data.disabledAt = null;
  } else if (patch.enabled === false) {
    data.enabled = false;
  }
  const row = (await db.update({
    where: { id },
    data,
  })) as unknown as PartnerWebhookRow;
  return toView(row);
}

export async function deleteWebhook(deps: WebhookServiceDeps, id: string): Promise<void> {
  const db = store(deps);
  await db.delete({ where: { id } });
}

export interface WebhookDeliveryRow {
  id: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  attempts: number;
  deliveredAt?: Date | null;
  nextAttemptAt: Date;
  createdAt?: Date;
}

function deliveryStore(deps: WebhookServiceDeps) {
  if (!deps.prisma?.webhookDelivery) throw new Error('webhook service requires webhookDelivery deps');
  const d = deps.prisma.webhookDelivery;
  return {
    create: d.create as (args: { data: Record<string, unknown> }) => Promise<unknown>,
    findMany: d.findMany as (args?: Record<string, unknown>) => Promise<unknown>,
    update: d.update as (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<unknown>,
    updateMany: d.updateMany as (args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => Promise<{ count: number }>,
  };
}

/** Rows swept per worker tick. */
export const WEBHOOK_WORKER_BATCH = 50;
/** A worker owns a delivery for at most 45 seconds; expired claims are reclaimable. */
export const WEBHOOK_DELIVERY_LEASE_MS = 45_000;
/** Partner receivers must tolerate at-least-once delivery after a crash post-send. */
export const WEBHOOK_HTTP_TIMEOUT_MS = 8_000;

/**
 * Persist one outbound delivery to the outbox. The worker retries it across
 * restarts — the old in-process chain lost pending retries on restart.
 * Never blocks the caller; failures surface in the worker tick.
 */
export async function enqueueWebhookDelivery(
  deps: WebhookServiceDeps,
  webhook: { id: string },
  payload: Record<string, unknown>,
): Promise<WebhookDeliveryRow> {
  const db = deliveryStore(deps);
  const row = (await db.create({
    data: {
      webhookId: webhook.id,
      event: String(payload.event ?? ''),
      payload,
    },
  })) as unknown as WebhookDeliveryRow;
  return row;
}

/**
 * One worker tick: atomically claim due outbox rows before network I/O.
 *
 * PostgreSQL SKIP LOCKED prevents two monolith replicas from selecting the same
 * pending row. A lease token fences stale workers from acknowledging or
 * rescheduling a row after its lease has been reclaimed. HTTP is bounded by a
 * deadline; each retry is persisted with exponential backoff.
 *
 * Delivery remains at-least-once: if the receiver commits and this process dies
 * before acknowledgement, the row will be retried after its lease expires.
 * Receivers should deduplicate on X-Faltu-Delivery-Id.
 */
export async function processWebhookDeliveries(
  deps: WebhookServiceDeps,
): Promise<number> {
  const db = store(deps);
  const outbox = deliveryStore(deps);
  const now = deps.now ?? (() => new Date());
  const leaseToken = randomBytes(16).toString('hex');
  const leaseUntil = new Date(now().getTime() + WEBHOOK_DELIVERY_LEASE_MS);

  const prisma = deps.prisma as unknown as {
    $transaction?: <T>(fn: (tx: {
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<WebhookDeliveryRow[]>;
    }) => Promise<T>) => Promise<T>;
  };

  let rows: WebhookDeliveryRow[];
  if (prisma.$transaction) {
    rows = await prisma.$transaction((tx) => tx.$queryRaw`
      WITH due AS (
        SELECT "id"
        FROM "WebhookDelivery"
        WHERE "deliveredAt" IS NULL
          AND "nextAttemptAt" <= ${now()}
          AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now()})
        ORDER BY "createdAt" ASC
        LIMIT ${WEBHOOK_WORKER_BATCH}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "WebhookDelivery" AS delivery
      SET
        "lockedUntil" = ${leaseUntil},
        "leaseToken" = ${leaseToken},
        "updatedAt" = ${now()}
      FROM due
      WHERE delivery."id" = due."id"
      RETURNING delivery."id", delivery."webhookId", delivery."event",
        delivery."payload", delivery."attempts", delivery."deliveredAt",
        delivery."nextAttemptAt", delivery."createdAt",
        delivery."lockedUntil", delivery."leaseToken"
    `);
  } else {
    rows = (await outbox.findMany({
      where: { deliveredAt: null, nextAttemptAt: { lte: now() } },
      orderBy: { createdAt: 'asc' },
      take: WEBHOOK_WORKER_BATCH,
    })) as unknown as WebhookDeliveryRow[];
  }
  if (rows.length === 0) return 0;

  const mark = async (row: WebhookDeliveryRow, data: Record<string, unknown>): Promise<boolean> => {
    if (prisma.$transaction) {
      const result = await outbox.updateMany({
        where: { id: row.id, deliveredAt: null, leaseToken },
        data: { ...data, lockedUntil: null, leaseToken: null },
      });
      return result.count === 1;
    }
    await outbox.update({ where: { id: row.id }, data });
    return true;
  };

  let handled = 0;
  for (const row of rows) {
    if (prisma.$transaction && row.leaseToken !== leaseToken) continue;
    const webhook = (await db.findUnique({ where: { id: row.webhookId } })) as unknown as
      | PartnerWebhookRow
      | null;
    if (!webhook || !webhook.enabled) {
      if (await mark(row, { deliveredAt: now(), attempts: row.attempts + 1 })) handled += 1;
      continue;
    }

    const body = JSON.stringify(row.payload);
    let failure: string | null = null;
    try {
      await assertPublicResolvedHost(new URL(webhook.url).hostname, deps.lookupHost, deps.allowPrivateHosts);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), WEBHOOK_HTTP_TIMEOUT_MS);
      try {
        const sender = deps.post ?? ((url, init) => fetch(url, init));
        const response = await sender(webhook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Faltu-Signature': signPartnerWebhook(webhook.secret, body),
            'X-Faltu-Event': row.event,
            'X-Faltu-Delivery-Id': row.id,
          },
          body,
          signal: controller.signal,
        } as Parameters<NonNullable<WebhookServiceDeps['post']>>[1]);
        if (!response.ok) failure = `HTTP_${response.status ?? 'ERROR'}`;
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      failure = err instanceof Error ? err.name : 'DELIVERY_FAILED';
    }

    if (failure === null) {
      const acknowledged = await mark(row, { deliveredAt: now() });
      if (acknowledged) {
        await db.update({
          where: { id: webhook.id },
          data: { failureCount: 0, lastSuccessAt: now(), lastFailureAt: null },
        });
        handled += 1;
      }
      continue;
    }

    const failures = webhook.failureCount + 1;
    if (shouldDisableWebhook(failures)) {
      await db.update({
        where: { id: webhook.id },
        data: { failureCount: failures, lastFailureAt: now(), enabled: false, disabledAt: now() },
      });
      if (await mark(row, { deliveredAt: now(), attempts: row.attempts + 1 })) handled += 1;
    } else {
      const scheduled = await mark(row, {
        attempts: row.attempts + 1,
        nextAttemptAt: new Date(now().getTime() + nextWebhookRetryDelayMs(failures)),
      });
      if (scheduled) {
        await db.update({
          where: { id: webhook.id },
          data: { failureCount: failures, lastFailureAt: now() },
        });
        handled += 1;
      }
    }
  }
  return handled;
}
