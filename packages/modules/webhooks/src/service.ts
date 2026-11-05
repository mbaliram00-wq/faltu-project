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
  /** Internal overrides for bounded PostgreSQL integration tests. */
  deliveryLeaseMs?: number;
  httpTimeoutMs?: number;
  dnsTimeoutMs?: number;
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
 * Persist one outbound delivery to the durable outbox. The worker retries it
 * across restarts; enqueueing never performs network I/O.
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

/** Small claim batch bounds outstanding requests and lease age. */
export const WEBHOOK_WORKER_BATCH = 5;
/** Each claimed row is held for 45s and renewed before its outbound POST. */
export const WEBHOOK_DELIVERY_LEASE_MS = 45_000;
/** Maximum time a delivery request may remain in flight. */
export const WEBHOOK_HTTP_TIMEOUT_MS = 8_000;
/** Bound DNS resolution so it cannot consume an unbounded portion of the lease. */
export const WEBHOOK_DNS_TIMEOUT_MS = 3_000;

async function assertPublicResolvedHostWithinDeadline(
  hostname: string,
  deps: WebhookServiceDeps,
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      assertPublicResolvedHost(hostname, deps.lookupHost, deps.allowPrivateHosts),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('webhook DNS lookup timed out')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Claim at most five rows, process them concurrently, and renew each lease
 * immediately before the network side effect. DNS + HTTP deadlines are
 * strictly shorter than the renewed 45s lease. This makes each row's network window
 * bounded and prevents a queued row from expiring behind earlier deliveries.
 *
 * Failure streak changes use PostgreSQL's atomic increment and take effect
 * in database commit order, so concurrent deliveries cannot lose increments.
 * Delivery is at-least-once after a crash post-receiver-commit; partners must
 * deduplicate using X-Faltu-Delivery-Id.
 */
export async function processWebhookDeliveries(deps: WebhookServiceDeps): Promise<number> {
  const db = store(deps);
  const outbox = deliveryStore(deps);
  const now = deps.now ?? (() => new Date());
  const leaseMs = deps.deliveryLeaseMs ?? WEBHOOK_DELIVERY_LEASE_MS;
  const httpTimeoutMs = deps.httpTimeoutMs ?? WEBHOOK_HTTP_TIMEOUT_MS;
  const dnsTimeoutMs = deps.dnsTimeoutMs ?? WEBHOOK_DNS_TIMEOUT_MS;
  if (leaseMs <= httpTimeoutMs + dnsTimeoutMs) {
    throw new Error('webhook lease must exceed DNS + HTTP deadlines');
  }
  const claimTime = now();
  const leaseUntil = new Date(claimTime.getTime() + leaseMs);
  const leaseToken = randomBytes(16).toString('hex');
  const prisma = deps.prisma as unknown as {
    $transaction?: <T>(fn: (tx: {
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<WebhookDeliveryRow[]>;
    }) => Promise<T>) => Promise<T>;
  };
  if (!prisma.$transaction) throw new Error('webhook worker requires transactional PostgreSQL claim support');

  const rows = await prisma.$transaction((tx) => tx.$queryRaw`
    WITH due AS (
      SELECT "id"
      FROM "WebhookDelivery"
      WHERE "deliveredAt" IS NULL
        AND "nextAttemptAt" <= ${claimTime}
        AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${claimTime})
      ORDER BY "createdAt" ASC
      LIMIT ${WEBHOOK_WORKER_BATCH}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "WebhookDelivery" AS delivery
    SET "lockedUntil" = ${leaseUntil}
        , "leaseToken" = ${leaseToken}
        , "updatedAt" = ${claimTime}
    FROM due
    WHERE delivery."id" = due."id"
    RETURNING delivery."id", delivery."webhookId", delivery."event",
      delivery."payload", delivery."attempts", delivery."deliveredAt",
      delivery."nextAttemptAt", delivery."createdAt",
      delivery."lockedUntil", delivery."leaseToken"
  `) as WebhookDeliveryRow[];
  if (rows.length === 0) return 0;

  const mark = async (row: WebhookDeliveryRow, data: Record<string, unknown>): Promise<boolean> => {
    const checkedAt = now();
    const result = await outbox.updateMany({
      where: {
        id: row.id,
        deliveredAt: null,
        leaseToken,
        lockedUntil: { gt: checkedAt },
      },
      data: { ...data, lockedUntil: null, leaseToken: null },
    });
    return result.count === 1;
  };

  const recordFailure = async (row: WebhookDeliveryRow, webhook: PartnerWebhookRow): Promise<boolean> => {
    // Atomic SQL increment, with the returned row defining this failure's
    // place in the endpoint's serialized completion order.
    const updated = (await db.update({
      where: { id: webhook.id },
      data: { failureCount: { increment: 1 }, lastFailureAt: now() },
    })) as PartnerWebhookRow;
    const failures = updated.failureCount;
    const disable = shouldDisableWebhook(failures);
    if (disable) {
      await db.update({
        where: { id: webhook.id },
        data: { enabled: false, disabledAt: now() },
      });
    }
    return mark(row, {
      attempts: row.attempts + 1,
      nextAttemptAt: new Date(now().getTime() + nextWebhookRetryDelayMs(failures)),
      ...(disable ? { deliveredAt: now() } : {}),
    });
  };


  const sendOne = async (row: WebhookDeliveryRow): Promise<boolean> => {
    if (row.leaseToken !== leaseToken) return false;
    const webhook = (await db.findUnique({ where: { id: row.webhookId } })) as PartnerWebhookRow | null;
    if (!webhook || !webhook.enabled) {
      return mark(row, { deliveredAt: now(), attempts: row.attempts + 1 });
    }

    let responseOk = false;
    try {
      await assertPublicResolvedHostWithinDeadline(new URL(webhook.url).hostname, deps, dnsTimeoutMs);
    } catch {
      // A DNS timeout or blocked address is a failed attempt, not a POST.
      return recordFailure(row, webhook);
    }

    // Renew only if this worker still owns an unexpired lease. A stale worker
    // must not issue the external POST after another worker has reclaimed it.
    const renewedAt = now();
    const renewed = await outbox.updateMany({
      where: {
        id: row.id,
        deliveredAt: null,
        leaseToken,
        lockedUntil: { gt: renewedAt },
      },
      data: { lockedUntil: new Date(renewedAt.getTime() + leaseMs) },
    });
    if (renewed.count !== 1) return false;

    const body = JSON.stringify(row.payload);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), httpTimeoutMs);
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
      });
      responseOk = response.ok;
    } catch {
      responseOk = false;
    } finally {
      clearTimeout(timer);
    }

    if (responseOk) {
      const acknowledged = await mark(row, { deliveredAt: now() });
      if (acknowledged) {
        await db.update({
          where: { id: webhook.id },
          data: { failureCount: 0, lastSuccessAt: now(), lastFailureAt: null },
        });
      }
      return acknowledged;
    }
    return recordFailure(row, webhook);
  };

  // Bounded concurrency: no more than five partner POSTs per monolith tick.
  const results = await Promise.all(rows.map((row) => sendOne(row)));
  return results.filter(Boolean).length;
}
