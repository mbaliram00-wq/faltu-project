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
      updateMany: unknown;
      delete: unknown;
    };
    webhookDelivery: {
      create: unknown;
      findMany: unknown;
      update: unknown;
      updateMany: unknown;
    };
    $transaction?: unknown;
  };
  /** POST sender — global fetch in monolith, mock in tests. */
  post?: (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  }) => Promise<{
    ok: boolean;
    status?: number;
  }>;
  /** Integration-test override for delayed receiver scenarios. */
  postTimeoutMs?: number;
  /** Integration-test override for lease heartbeat cadence. */
  leaseHeartbeatMs?: number;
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
    updateMany: p.partnerWebhook.updateMany as (args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => Promise<{ count: number }>,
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
  lockedUntil?: Date | null;
  leaseToken?: string | null;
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


/**
 * Persist one outbound delivery to the outbox. The worker retries it across
 * restarts — the in-process chain lost pending retries on restart.
 * Never blocks the caller; failures surface in the worker tick.
 */
export async function enqueueWebhookDelivery(
  deps: WebhookServiceDeps,
  webhook: { id: string },
  payload: Record<string, unknown>,
): Promise<WebhookDeliveryRow> {
  const outbox = deliveryStore(deps);
  const row = (await outbox.create({
    data: {
      webhookId: webhook.id,
      event: String(payload.event ?? ''),
      payload,
    },
  })) as unknown as WebhookDeliveryRow;
  return row;
}

/** Rows claimed per replica tick; sent concurrently so all leases are used promptly. */
export const WEBHOOK_WORKER_BATCH = 5;
/** A delivery lease is renewed while its outbound request is active. */
export const WEBHOOK_DELIVERY_LEASE_MS = 45_000;
export const WEBHOOK_LEASE_HEARTBEAT_MS = 15_000;
export const WEBHOOK_DNS_TIMEOUT_MS = 3_000;
/** Partner receivers must tolerate at-least-once delivery after a sender crash. */
export const WEBHOOK_HTTP_TIMEOUT_MS = 8_000;

async function assertPublicResolvedHostWithinDeadline(
  hostname: string,
  deps: WebhookServiceDeps,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      assertPublicResolvedHost(hostname, deps.lookupHost, deps.allowPrivateHosts),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('webhook DNS lookup timed out')), WEBHOOK_DNS_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Process a bounded claim batch. The database claim/token is the cross-replica
 * coordinator; the monolith runs at most one batch at a time per replica.
 * Every row is renewed immediately before POST and heartbeated during the
 * request, so an expired/superseded claim cannot send or acknowledge.
 *
 * Failure streaks use atomic increments, and the disable update is conditional
 * on the current count still being >= threshold. A success that serializes
 * first resets the streak and prevents a stale failure from disabling it.
 * Delivery remains at-least-once; receivers deduplicate by delivery ID.
 */
export async function processWebhookDeliveries(deps: WebhookServiceDeps): Promise<number> {
  const db = store(deps);
  const leaseToken = randomBytes(16).toString('hex');
  const prisma = deps.prisma as unknown as {
    $transaction?: <T>(fn: (tx: {
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>;
      partnerWebhook: {
        update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
      };
      webhookDelivery: {
        update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
      };
    }) => Promise<T>, options?: { maxWait?: number; timeout?: number }) => Promise<T>;
  };
  if (!prisma.$transaction) throw new Error('webhook worker requires transactional PostgreSQL claim support');

  const rows = await prisma.$transaction((tx) => tx.$queryRaw`
    WITH due AS (
      SELECT "id"
      FROM "WebhookDelivery"
      WHERE "deliveredAt" IS NULL
        AND "nextAttemptAt" <= clock_timestamp()
        AND ("lockedUntil" IS NULL OR "lockedUntil" <= clock_timestamp())
      ORDER BY "createdAt" ASC
      LIMIT ${WEBHOOK_WORKER_BATCH}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "WebhookDelivery" AS delivery
    SET "lockedUntil" = clock_timestamp() + (${WEBHOOK_DELIVERY_LEASE_MS} * INTERVAL '1 millisecond'),
        "leaseToken" = ${leaseToken},
        "updatedAt" = clock_timestamp()
    FROM due
    WHERE delivery."id" = due."id"
    RETURNING delivery."id", delivery."webhookId", delivery."event",
      delivery."payload", delivery."attempts", delivery."deliveredAt",
      delivery."nextAttemptAt", delivery."createdAt",
      delivery."lockedUntil", delivery."leaseToken"
  `);
  if (rows.length === 0) return 0;

  const post = deps.post ?? ((url, init) => fetch(url, init));
  const postTimeoutMs = deps.postTimeoutMs ?? WEBHOOK_HTTP_TIMEOUT_MS;
  const heartbeatMs = Math.max(100, deps.leaseHeartbeatMs ?? WEBHOOK_LEASE_HEARTBEAT_MS);

  /**
   * Finalize only while this token still owns an unexpired delivery. The
   * delivery and parent webhook rows are locked in the same short transaction,
   * so the streak increment/reset/disable and delivery acknowledgement cannot
   * partially commit or overwrite one another.
   */
  const finalize = async (
    row: WebhookDeliveryRow,
    outcome: 'success' | 'failure' | 'discard',
  ): Promise<boolean> => prisma.$transaction!(async (tx) => {
    const clockRows = await tx.$queryRaw`SELECT clock_timestamp() AS "now"`;
    const databaseNow = clockRows[0]?.now;
    if (!databaseNow) throw new Error('webhook finalization could not read PostgreSQL clock');
    const timestamp = new Date(databaseNow);
    const owned = await tx.$queryRaw
      `SELECT "id" FROM "WebhookDelivery"
       WHERE "id" = ${row.id}
         AND "deliveredAt" IS NULL
         AND "leaseToken" = ${leaseToken}
         AND "lockedUntil" > clock_timestamp()
       FOR UPDATE`;
    if (owned.length === 0) return false;

    const webhookRows = await tx.$queryRaw
      `SELECT "id", "failureCount", "enabled" FROM "PartnerWebhook"
       WHERE "id" = ${row.webhookId}
       FOR UPDATE`;
    const webhook = webhookRows[0];
    const leaseClear = { lockedUntil: null, leaseToken: null };

    if (!webhook || webhook.enabled !== true || outcome === 'discard') {
      await tx.webhookDelivery.update({
        where: { id: row.id },
        data: { deliveredAt: timestamp, attempts: row.attempts + 1, ...leaseClear },
      });
      return true;
    }

    if (outcome === 'success') {
      await tx.partnerWebhook.update({
        where: { id: row.webhookId },
        data: { failureCount: 0, lastSuccessAt: timestamp, lastFailureAt: null },
      });
      await tx.webhookDelivery.update({
        where: { id: row.id },
        data: { deliveredAt: timestamp, ...leaseClear },
      });
      return true;
    }

    // The parent row is locked until commit. This makes the read + increment
    // serial with other successes/failures for the same webhook endpoint.
    const failures = Number(webhook.failureCount) + 1;
    const disable = shouldDisableWebhook(failures);
    await tx.partnerWebhook.update({
      where: { id: row.webhookId },
      data: {
        failureCount: failures,
        lastFailureAt: timestamp,
        ...(disable ? { enabled: false, disabledAt: timestamp } : {}),
      },
    });
    await tx.webhookDelivery.update({
      where: { id: row.id },
      data: {
        attempts: row.attempts + 1,
        nextAttemptAt: new Date(timestamp.getTime() + nextWebhookRetryDelayMs(failures)),
        ...(disable ? { deliveredAt: timestamp } : {}),
        ...leaseClear,
      },
    });
    return true;
  }, { maxWait: 5_000, timeout: 15_000 });

  const processRow = async (row: WebhookDeliveryRow): Promise<boolean> => {
    if (row.leaseToken !== leaseToken) return false;
    const webhook = (await db.findUnique({ where: { id: row.webhookId } })) as PartnerWebhookRow | null;
    if (!webhook || !webhook.enabled) return finalize(row, 'discard');

    try {
      await assertPublicResolvedHostWithinDeadline(new URL(webhook.url).hostname, deps);
    } catch {
      return finalize(row, 'failure');
    }

    // Revalidate and extend ownership immediately before opening the socket.
    // Use PostgreSQL time: application hosts can have different wall clocks.
    const renewed = await prisma.$transaction!(tx => tx.$queryRaw`
      UPDATE "WebhookDelivery"
      SET "lockedUntil" = clock_timestamp() + (${WEBHOOK_DELIVERY_LEASE_MS} * INTERVAL '1 millisecond')
      WHERE "id" = ${row.id}
        AND "deliveredAt" IS NULL
        AND "leaseToken" = ${leaseToken}
        AND "lockedUntil" > clock_timestamp()
      RETURNING "id"
    `, { maxWait: 5_000, timeout: 5_000 });
    if (renewed.length !== 1) return false;

    const controller = new AbortController();
    let leaseLost = false;
    let heartbeatBusy = false;
    let heartbeatPromise: Promise<void> | null = null;
    const heartbeat = setInterval(() => {
      if (heartbeatBusy || leaseLost) return;
      heartbeatBusy = true;
      heartbeatPromise = prisma.$transaction!(tx => tx.$queryRaw`
        UPDATE "WebhookDelivery"
        SET "lockedUntil" = clock_timestamp() + (${WEBHOOK_DELIVERY_LEASE_MS} * INTERVAL '1 millisecond')
        WHERE "id" = ${row.id}
          AND "deliveredAt" IS NULL
          AND "leaseToken" = ${leaseToken}
          AND "lockedUntil" > clock_timestamp()
        RETURNING "id"
      `, { maxWait: 5_000, timeout: 5_000 }).then((result) => {
        if (result.length !== 1) {
          leaseLost = true;
          controller.abort();
        }
      }).catch(() => {
        leaseLost = true;
        controller.abort();
      }).finally(() => {
        heartbeatBusy = false;
        heartbeatPromise = null;
      });
    }, heartbeatMs);
    (heartbeat as unknown as { unref?: () => void }).unref?.();

    let ok = false;
    try {
      const body = JSON.stringify(row.payload);
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error('webhook HTTP deadline exceeded'));
        }, postTimeoutMs);
        controller.signal.addEventListener('abort', () => {
          reject(new Error('webhook request aborted'));
        }, { once: true });
      });
      try {
        const response = await Promise.race([
          post(webhook.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Faltu-Signature': signPartnerWebhook(webhook.secret, body),
              'X-Faltu-Event': row.event,
              'X-Faltu-Delivery-Id': row.id,
            },
            body,
            signal: controller.signal,
          }),
          deadline,
        ]);
        ok = response.ok;
      } catch {
        ok = false;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    } finally {
      clearInterval(heartbeat);
      if (heartbeatPromise) await heartbeatPromise;
    }

    if (leaseLost) return false;
    return finalize(row, ok ? 'success' : 'failure');
  };

  const results = await Promise.all(rows.map(processRow));
  return results.filter(Boolean).length;
}

