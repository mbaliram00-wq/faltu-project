import { createHmac, randomBytes } from 'node:crypto';
import { notFound } from '@faltu/utils/error';

/** Consecutive failures before a webhook is auto-disabled (1 initial + 4 retries). */
export const WEBHOOK_MAX_FAILURES = 5;
/** Retries after the initial attempt (each scheduled with backoff). */
export const WEBHOOK_MAX_RETRIES = 4;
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
  };
  /** POST sender — global fetch in monolith, mock in tests. */
  post?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
    ok: boolean;
    status?: number;
  }>;
  /** In-process backoff sleep — real timer in monolith, fake timers in tests. */
  sleep?: (ms: number) => Promise<void>;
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

/**
 * One delivery + full retry chain. Best-effort: never throws. On success resets
 * the failure streak; on failure increments it and retries with exponential
 * backoff until WEBHOOK_MAX_FAILURES, then disables the webhook.
 */
export async function deliverWebhook(
  deps: WebhookServiceDeps,
  webhook: PartnerWebhookRow,
  payload: Record<string, unknown>,
  attempt = 0,
): Promise<boolean> {
  const db = store(deps);
  const body = JSON.stringify(payload);
  const post = deps.post ?? ((url, init) => fetch(url, init));
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => new Date());

  let ok: boolean;
  try {
    const res = await post(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WerOne-Signature': signPartnerWebhook(webhook.secret, body),
        'X-WerOne-Event': String(payload.event ?? ''),
      },
      body,
    });
    ok = res.ok;
  } catch {
    ok = false;
  }

  if (ok) {
    await db.update({
      where: { id: webhook.id },
      data: { failureCount: 0, lastSuccessAt: now(), lastFailureAt: null },
    });
    return true;
  }

  const failures = webhook.failureCount + 1;
  await db.update({
    where: { id: webhook.id },
    data: { failureCount: failures, lastFailureAt: now() },
  });
  if (shouldDisableWebhook(failures)) {
    await db.update({
      where: { id: webhook.id },
      data: { enabled: false, disabledAt: now() },
    });
    return false;
  }
  if (attempt < WEBHOOK_MAX_RETRIES) {
    await sleep(nextWebhookRetryDelayMs(attempt + 1));
    return deliverWebhook(deps, { ...webhook, failureCount: failures }, payload, attempt + 1);
  }
  return false;
}

