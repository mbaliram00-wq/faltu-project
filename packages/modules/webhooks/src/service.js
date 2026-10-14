import { createHmac, randomBytes } from 'node:crypto';
import { notFound } from '@faltu/utils/error';
import { assertPublicResolvedHost } from './url-guard.js';
/** Consecutive failures before a webhook is auto-disabled (1 initial + 4 retries). */
export const WEBHOOK_MAX_FAILURES = 5;
/** Exponential backoff base: 2s, 4s, 8s, 16s (cap 60s). */
export const WEBHOOK_RETRY_BASE_MS = 2_000;
export const WEBHOOK_RETRY_CAP_MS = 60_000;
/** Delay before retry `attempt` (1 = first retry). */
export function nextWebhookRetryDelayMs(attempt) {
    if (attempt < 1)
        return 0;
    return Math.min(WEBHOOK_RETRY_CAP_MS, WEBHOOK_RETRY_BASE_MS * 2 ** (attempt - 1));
}
/** True once consecutive failures reach the disable threshold. */
export function shouldDisableWebhook(failureCount) {
    return failureCount >= WEBHOOK_MAX_FAILURES;
}
/**
 * HMAC-SHA256 signing header for outbound deliveries. Format `sha256=<hex>`
 * matches the inbound verifier contract in WEBHOOKS_REFERENCE.md §4.
 */
export function signPartnerWebhook(secret, body) {
    return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}
function store(deps) {
    if (!deps.prisma)
        throw new Error('webhook service requires prisma deps');
    const p = deps.prisma;
    return {
        create: p.partnerWebhook.create,
        findMany: p.partnerWebhook.findMany,
        findUnique: p.partnerWebhook.findUnique,
        update: p.partnerWebhook.update,
        delete: p.partnerWebhook.delete,
    };
}
function toView(row) {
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
export async function createWebhook(deps, input) {
    const db = store(deps);
    const secret = input.secret ?? randomBytes(32).toString('hex');
    const row = (await db.create({
        data: { storeId: input.storeId, url: input.url, secret },
    }));
    return { ...toView(row), secret };
}
export async function listWebhooks(deps, storeId) {
    const db = store(deps);
    const rows = (await db.findMany({
        where: storeId ? { storeId } : {},
        orderBy: { createdAt: 'asc' },
    }));
    return rows.map(toView);
}
export async function updateWebhook(deps, id, patch) {
    const db = store(deps);
    const existing = (await db.findUnique({
        where: { id },
    }));
    if (!existing)
        throw notFound('Webhook');
    const data = {};
    if (patch.url !== undefined)
        data.url = patch.url;
    if (patch.secret !== undefined)
        data.secret = patch.secret;
    if (patch.enabled === true) {
        // Re-enabling resets the failure streak and clears the disabled flag.
        data.enabled = true;
        data.failureCount = 0;
        data.disabledAt = null;
    }
    else if (patch.enabled === false) {
        data.enabled = false;
    }
    const row = (await db.update({
        where: { id },
        data,
    }));
    return toView(row);
}
export async function deleteWebhook(deps, id) {
    const db = store(deps);
    await db.delete({ where: { id } });
}
function deliveryStore(deps) {
    if (!deps.prisma?.webhookDelivery)
        throw new Error('webhook service requires webhookDelivery deps');
    const d = deps.prisma.webhookDelivery;
    return {
        create: d.create,
        findMany: d.findMany,
        update: d.update,
    };
}
/** Rows swept per worker tick. */
export const WEBHOOK_WORKER_BATCH = 50;
/**
 * Persist one outbound delivery to the outbox. The worker retries it across
 * restarts — the old in-process chain lost pending retries on restart.
 * Never blocks the caller; failures surface in the worker tick.
 */
export async function enqueueWebhookDelivery(deps, webhook, payload) {
    const db = deliveryStore(deps);
    const row = (await db.create({
        data: {
            webhookId: webhook.id,
            event: String(payload.event ?? ''),
            payload,
        },
    }));
    return row;
}
/**
 * One worker tick: sweep due outbox rows, attempt each once, schedule retry
 * with exponential backoff, disable the webhook at the failure threshold.
 * Idempotent — safe to run on every tick. Best-effort: never throws.
 */
export async function processWebhookDeliveries(deps) {
    const db = store(deps);
    const outbox = deliveryStore(deps);
    const post = deps.post ?? ((url, init) => fetch(url, init));
    const now = deps.now ?? (() => new Date());
    const rows = (await outbox.findMany({
        where: { deliveredAt: null, nextAttemptAt: { lte: now() } },
        orderBy: { createdAt: 'asc' },
        take: WEBHOOK_WORKER_BATCH,
    }));
    if (rows.length === 0)
        return 0;
    let handled = 0;
    for (const row of rows) {
        const webhook = (await db.findUnique({ where: { id: row.webhookId } }));
        // Webhook gone or disabled — dead-letter the row (dropped, no DLQ).
        if (!webhook || !webhook.enabled) {
            await outbox.update({
                where: { id: row.id },
                data: { deliveredAt: now(), attempts: row.attempts + 1 },
            });
            handled += 1;
            continue;
        }
        const body = JSON.stringify(row.payload);
        // Audit H3: DNS-rebinding guard — re-resolve at delivery and refuse
        // addresses in private/link-local ranges, even if the hostname looked
        // public at registration time.
        let ok;
        try {
            await assertPublicResolvedHost(new URL(webhook.url).hostname, deps.lookupHost, deps.allowPrivateHosts);
            const res = await post(webhook.url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Faltu-Signature': signPartnerWebhook(webhook.secret, body),
                    'X-Faltu-Event': row.event,
                },
                body,
            });
            ok = res.ok;
        }
        catch {
            ok = false;
        }
        if (ok) {
            await outbox.update({
                where: { id: row.id },
                data: { deliveredAt: now() },
            });
            await db.update({
                where: { id: webhook.id },
                data: { failureCount: 0, lastSuccessAt: now(), lastFailureAt: null },
            });
            handled += 1;
            continue;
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
            await outbox.update({
                where: { id: row.id },
                data: { deliveredAt: now(), attempts: failures },
            });
        }
        else {
            await outbox.update({
                where: { id: row.id },
                data: {
                    attempts: failures,
                    nextAttemptAt: new Date(now().getTime() + nextWebhookRetryDelayMs(failures)),
                },
            });
        }
        handled += 1;
    }
    return handled;
}
//# sourceMappingURL=service.js.map