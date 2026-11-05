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
  /** Internal worker overrides used by deterministic timeout tests. */
  postTimeoutMs?: number;
  dnsTimeoutMs?: number;
  deliveryLeaseMs?: number;
  transactionTimeoutMs?: number;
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

/** Maximum rows one worker invocation may process. Rows are claimed individually. */
export const WEBHOOK_WORKER_BATCH = 50;
/** One delivery claim is renewed immediately before a bounded HTTP request. */
export const WEBHOOK_DELIVERY_LEASE_MS = 45_000;
/** Outbound network calls have hard deadlines below the refreshed row lease. */
export const WEBHOOK_HTTP_TIMEOUT_MS = 8_000;
export const WEBHOOK_DNS_TIMEOUT_MS = 3_000;
export const WEBHOOK_TRANSACTION_TIMEOUT_MS = 10_000;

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
 * Claim one due delivery at a time. The database lease therefore starts close
 * to the send attempt rather than expiring while a large sequential batch waits.
 * Multiple monolith replicas coordinate through PostgreSQL SKIP LOCKED; Redis
 * is not part of delivery correctness.
 *
 * DNS resolution is bounded and the lease is renewed immediately before POST.
 * The hard HTTP deadline is shorter than that renewed lease. Outcome writes
 * verify the fencing token in a transaction and update the parent failure
 * streak with a database-side increment, so concurrent failures cannot be lost.
 *
 * Delivery remains at-least-once if a receiver commits and the sender crashes
 * before local acknowledgement. Receivers must deduplicate the delivery ID.
 */
export async function processWebhookDeliveries(deps: WebhookServiceDeps): Promise<number> {
  const db = store(deps);
  const outbox = deliveryStore(deps);
  const now = deps.now ?? (() => new Date());
  const postTimeoutMs = deps.postTimeoutMs ?? WEBHOOK_HTTP_TIMEOUT_MS;
  const dnsTimeoutMs = deps.dnsTimeoutMs ?? WEBHOOK_DNS_TIMEOUT_MS;
  const leaseMs = deps.deliveryLeaseMs ?? WEBHOOK_DELIVERY_LEASE_MS;
  const txTimeoutMs = deps.transactionTimeoutMs ?? WEBHOOK_TRANSACTION_TIMEOUT_MS;
  const post = deps.post ?? ((url, init) => fetch(url, init));
  const prisma = deps.prisma as unknown as {
    $transaction?: <T>(
      fn: (tx: {
        $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;
        partnerWebhook: {
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<PartnerWebhookRow>;
        };
        webhookDelivery: {
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
        };
      }) => Promise<T>,
      options?: { maxWait?: number; timeout?: number },
    ) => Promise<T>;
  };
  if (typeof prisma.$transaction !== 'function') {
    throw new Error('webhook worker requires transactional PostgreSQL claim/finalize support');
  }

  let handled = 0;
  for (let index = 0; index < WEBHOOK_WORKER_BATCH; index += 1) {
    const claimTime = now();
    const leaseToken = randomBytes(16).toString('hex');
    const leaseUntil = new Date(claimTime.getTime() + leaseMs);
    const claimedRows = await prisma.$transaction(async (tx) => {
      return tx.$queryRaw`
        WITH due AS (
          SELECT "id"
          FROM "WebhookDelivery"
          WHERE "deliveredAt" IS NULL
            AND "nextAttemptAt" <= ${claimTime}
            AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${claimTime})
          ORDER BY "createdAt" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "WebhookDelivery" AS delivery
        SET "lockedUntil" = ${leaseUntil},
            "leaseToken" = ${leaseToken},
            "updatedAt" = ${claimTime}
        FROM due
        WHERE delivery."id" = due."id"
        RETURNING delivery."id", delivery."webhookId", delivery."event",
          delivery."payload", delivery."attempts", delivery."deliveredAt",
          delivery."nextAttemptAt", delivery."createdAt",
          delivery."lockedUntil", delivery."leaseToken"
      ` as WebhookDeliveryRow[];
    }, { maxWait: 5_000, timeout: txTimeoutMs });
    const row = claimedRows[0] as WebhookDeliveryRow | undefined;
    if (!row) break;
    if (row.leaseToken !== leaseToken) continue;

    const webhook = (await db.findUnique({ where: { id: row.webhookId } })) as PartnerWebhookRow | null;
    let ok = false;
    let status: number | undefined;
    if (webhook?.enabled) {
      try {
        let dnsTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            assertPublicResolvedHost(new URL(webhook.url).hostname, deps.lookupHost, deps.allowPrivateHosts),
            new Promise<never>((_, reject) => {
              dnsTimer = setTimeout(() => reject(new Error('webhook DNS lookup timed out')), dnsTimeoutMs);
            }),
          ]);
        } finally {
          if (dnsTimer) clearTimeout(dnsTimer);
        }

        // Renew only if this worker still owns a non-expired fencing token.
        // This is deliberately the final database operation before the POST.
        const sendStart = now();
        const renewed = await outbox.updateMany({
          where: {
            id: row.id,
            deliveredAt: null,
            leaseToken,
            lockedUntil: { gt: sendStart },
          },
          data: { lockedUntil: new Date(sendStart.getTime() + leaseMs) },
        });
        if (renewed.count === 1) {
          const controller = new AbortController();
          let postTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            const body = JSON.stringify(row.payload);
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
              new Promise<never>((_, reject) => {
                postTimer = setTimeout(() => {
                  controller.abort();
                  reject(new Error('webhook POST timed out'));
                }, postTimeoutMs);
              }),
            ]);
            ok = response.ok;
            status = response.status;
          } finally {
            if (postTimer) clearTimeout(postTimer);
          }
        } else {
          // Another worker reclaimed this delivery after our DNS check.
          // Never make an external request with a stale lease.
          continue;
        }
      } catch {
        ok = false;
      }
    }

    const finishedAt = now();
    const finalized = await prisma.$transaction(async (tx) => {
      const owned = await tx.$queryRaw`
        SELECT "id"
        FROM "WebhookDelivery"
        WHERE "id" = ${row.id}
          AND "deliveredAt" IS NULL
          AND "leaseToken" = ${leaseToken}
          AND "lockedUntil" > ${finishedAt}
        FOR UPDATE
      `;
      if (owned.length === 0) return false;

      if (!webhook || !webhook.enabled) {
        await tx.webhookDelivery.update({
          where: { id: row.id },
          data: { deliveredAt: finishedAt, attempts: row.attempts + 1, lockedUntil: null, leaseToken: null },
        });
        return true;
      }

      if (ok) {
        await tx.partnerWebhook.update({
          where: { id: webhook.id },
          data: { failureCount: 0, lastSuccessAt: finishedAt, lastFailureAt: null },
        });
        await tx.webhookDelivery.update({
          where: { id: row.id },
          data: { deliveredAt: finishedAt, lockedUntil: null, leaseToken: null },
        });
        return true;
      }

      // Prisma's increment is a single SQL UPDATE, not a read/modify/write.
      // The parent row lock serializes failure increments and success resets.
      const failedWebhook = await tx.partnerWebhook.update({
        where: { id: webhook.id },
        data: { failureCount: { increment: 1 }, lastFailureAt: finishedAt },
      });
      const failures = failedWebhook.failureCount;
      const disable = shouldDisableWebhook(failures);
      if (disable) {
        await tx.partnerWebhook.update({
          where: { id: webhook.id },
          data: { enabled: false, disabledAt: finishedAt },
        });
      }
      await tx.webhookDelivery.update({
        where: { id: row.id },
        data: {
          attempts: row.attempts + 1,
          nextAttemptAt: new Date(finishedAt.getTime() + nextWebhookRetryDelayMs(failures)),
          ...(disable ? { deliveredAt: finishedAt } : {}),
          lockedUntil: null,
          leaseToken: null,
        },
      });
      return true;
    }, { maxWait: 5_000, timeout: txTimeoutMs });
    if (finalized) handled += 1;
  }
  return handled;
}
