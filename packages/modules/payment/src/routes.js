import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden, notFound, unauthorized } from '@faltu/utils/error';
import * as service from './service.js';
import { authorizeWebhook } from './webhook-auth.js';
import { normalizeWebhookBody } from './webhook-payload.js';
/** Same convention as POST /orders (order/src/routes.ts). */
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
export function createPaymentRoutes(deps = {}) {
    // Name must stay `paymentRoutes.*` for docs/scripts/check-api-contract.mjs markers.
    const paymentRoutes = Router();
    const checkoutSchema = z.object({
        orderId: z.string().uuid(),
        amountPaisa: z.number().int().positive().optional(),
        provider: z.string().min(1).optional(),
        /** Opaque tokenized-card handle (mock PSP fingerprint seam for card velocity). */
        cardToken: z.string().min(6).max(200).optional(),
    });
    const confirmSchema = z.object({
        gatewayTxId: z.string().min(1),
    });
    paymentRoutes.post('/checkout', requireAuth, validate(checkoutSchema), asyncHandler(async (req, res) => {
        const user = req.user;
        const input = { ...req.body, userId: user?.sub ?? 'anon' };
        // Idempotency-Key (optional): replay with the same key + same body returns
        // the existing payment (200) instead of a duplicate; X-Idempotency-Key
        // accepted as legacy alias (same convention as POST /orders).
        const idemKey = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key'];
        if (idemKey !== undefined) {
            const key = String(idemKey);
            if (!IDEMPOTENCY_KEY_RE.test(key)) {
                throw badRequest('Idempotency-Key must be 8–128 chars of [A-Za-z0-9._:-]');
            }
            input.idempotencyKey = key;
        }
        const { payment, replayed } = await service.createCheckout(input, deps);
        res.status(replayed ? 200 : 201).json(payment);
    }));
    // Static paths before /:id — body may be Stage 1 flat or Razorpay-like envelope
    paymentRoutes.post('/webhook', asyncHandler(async (req, res) => {
        const sharedSecret = req.headers['x-webhook-secret'] ?? undefined;
        const razorpaySignature = req.headers['x-razorpay-signature'] ?? undefined;
        const rawBody = req.rawBody?.toString('utf8');
        const normalized = normalizeWebhookBody(req.body);
        if (!normalized) {
            throw badRequest('Webhook body must be { paymentId, gatewayTxId } or Razorpay-like payload with notes.paymentId');
        }
        // ENV.md: x-razorpay-signature is verified with the dedicated Razorpay
        // secret (falls back to PAYMENT_WEBHOOK_SECRET) via the provider's
        // verifyWebhookSignature; x-webhook-secret uses authorizeWebhook.
        const authInput = { sharedSecret, razorpaySignature, rawBody };
        if (razorpaySignature && deps.razorpay) {
            const ok = deps.razorpay.verifyWebhookSignature(rawBody ?? '', razorpaySignature);
            if (!ok)
                throw unauthorized('Invalid webhook authentication');
            authInput.preVerified = true;
        }
        else if (!authorizeWebhook(deps.webhookSecret, authInput)) {
            throw unauthorized('Invalid webhook authentication');
        }
        // PAYMENT_ARCHITECTURE.md 3DS table: payment.failed → FAILED + cancel order;
        // payment.captured (and Stage 1 flat bodies with no event) → confirm.
        const event = normalized.event ?? '';
        const isFailure = event.endsWith('.failed') || event === 'refund.failed';
        const payment = isFailure
            ? await service.markFailedFromWebhook(normalized.paymentId, normalized.gatewayTxId, authInput, deps)
            : await service.confirmFromWebhook(normalized.paymentId, normalized.gatewayTxId, authInput, deps);
        res.json(payment);
    }));
    paymentRoutes.get('/', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        if (!service.canListPayments(user))
            throw forbidden('Payment list not allowed for this role');
        const status = req.query['status'] ? String(req.query['status']) : undefined;
        if (status && !['PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'].includes(status)) {
            throw badRequest(`Invalid payment status: ${status}`);
        }
        // Stage 172/222
        const statusPrefix = !status &&
            req.query['statusPrefix'] !== undefined &&
            req.query['statusPrefix'] !== ''
            ? String(req.query['statusPrefix']).slice(0, 32)
            : undefined;
        const statusSuffix = !status &&
            !statusPrefix &&
            req.query['statusSuffix'] !== undefined &&
            req.query['statusSuffix'] !== ''
            ? String(req.query['statusSuffix']).slice(0, 32)
            : undefined;
        // Stage 462
        const statusContains = !status &&
            !statusPrefix &&
            !statusSuffix &&
            req.query['statusContains'] !== undefined &&
            req.query['statusContains'] !== ''
            ? String(req.query['statusContains']).slice(0, 32)
            : undefined;
        // Stage 261
        let excludeStatus;
        if (!status &&
            req.query['excludeStatus'] !== undefined &&
            req.query['excludeStatus'] !== '') {
            excludeStatus = String(req.query['excludeStatus']);
            if (!['PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'].includes(excludeStatus)) {
                throw badRequest(`Invalid excludeStatus: ${excludeStatus}`);
            }
        }
        // Stage 302
        const excludeStatusPrefix = !status &&
            !excludeStatus &&
            req.query['excludeStatusPrefix'] !== undefined &&
            req.query['excludeStatusPrefix'] !== ''
            ? String(req.query['excludeStatusPrefix']).slice(0, 32)
            : undefined;
        // Stage 488
        const excludeStatusSuffix = !status &&
            !excludeStatus &&
            !excludeStatusPrefix &&
            req.query['excludeStatusSuffix'] !== undefined &&
            req.query['excludeStatusSuffix'] !== ''
            ? String(req.query['excludeStatusSuffix']).slice(0, 32)
            : undefined;
        // Stage 471
        const excludeStatusContains = !status &&
            !statusContains &&
            !excludeStatus &&
            !excludeStatusPrefix &&
            !excludeStatusSuffix &&
            req.query['excludeStatusContains'] !== undefined &&
            req.query['excludeStatusContains'] !== ''
            ? String(req.query['excludeStatusContains']).slice(0, 32)
            : undefined;
        // Stage 232
        let updatedSince;
        if (req.query['updatedSince'] !== undefined && req.query['updatedSince'] !== '') {
            const d = new Date(String(req.query['updatedSince']));
            if (Number.isNaN(d.getTime()))
                throw badRequest('updatedSince must be a valid ISO date-time');
            updatedSince = d.toISOString();
        }
        let updatedUntil;
        if (req.query['updatedUntil'] !== undefined && req.query['updatedUntil'] !== '') {
            const d = new Date(String(req.query['updatedUntil']));
            if (Number.isNaN(d.getTime()))
                throw badRequest('updatedUntil must be a valid ISO date-time');
            updatedUntil = d.toISOString();
        }
        // Stage 83: limit + offset
        let limit;
        if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
            const n = Number(req.query['limit']);
            if (!Number.isInteger(n) || n < 1 || n > 200) {
                throw badRequest('limit must be an integer 1–200');
            }
            limit = n;
        }
        let offset;
        if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
            const n = Number(req.query['offset']);
            if (!Number.isInteger(n) || n < 0 || n > 10_000) {
                throw badRequest('offset must be an integer 0–10000');
            }
            offset = n;
        }
        // Stage 90: provider filter
        const provider = req.query['provider'] !== undefined && req.query['provider'] !== ''
            ? String(req.query['provider']).slice(0, 32)
            : undefined;
        // Stage 94: sort
        let sort;
        if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
            const s = String(req.query['sort']);
            if (s !== 'created_asc' &&
                s !== 'created_desc' &&
                s !== 'amount_asc' &&
                s !== 'amount_desc' &&
                s !== 'status_asc' &&
                s !== 'status_desc' &&
                s !== 'provider_asc' &&
                s !== 'provider_desc' &&
                s !== 'userId_asc' &&
                s !== 'userId_desc' &&
                s !== 'orderId_asc' &&
                s !== 'orderId_desc' &&
                s !== 'gatewayTxId_asc' &&
                s !== 'gatewayTxId_desc') {
                throw badRequest('sort must be created_asc, created_desc, amount_asc, amount_desc, status_asc, status_desc, provider_asc, provider_desc, userId_asc, userId_desc, orderId_asc, orderId_desc, gatewayTxId_asc, or gatewayTxId_desc');
            }
            sort = s;
        }
        // Stage 108: amount bounds
        let minAmountPaisa;
        if (req.query['minAmountPaisa'] !== undefined && req.query['minAmountPaisa'] !== '') {
            const n = Number(req.query['minAmountPaisa']);
            if (!Number.isInteger(n) || n < 0) {
                throw badRequest('minAmountPaisa must be a non-negative integer');
            }
            minAmountPaisa = n;
        }
        let maxAmountPaisa;
        if (req.query['maxAmountPaisa'] !== undefined && req.query['maxAmountPaisa'] !== '') {
            const n = Number(req.query['maxAmountPaisa']);
            if (!Number.isInteger(n) || n < 0) {
                throw badRequest('maxAmountPaisa must be a non-negative integer');
            }
            maxAmountPaisa = n;
        }
        if (minAmountPaisa !== undefined &&
            maxAmountPaisa !== undefined &&
            minAmountPaisa > maxAmountPaisa) {
            throw badRequest('minAmountPaisa must be ≤ maxAmountPaisa');
        }
        // Stage 532
        let exactAmountPaisa;
        if (req.query['exactAmountPaisa'] !== undefined && req.query['exactAmountPaisa'] !== '') {
            const n = Number(req.query['exactAmountPaisa']);
            if (!Number.isInteger(n) || n < 0)
                throw badRequest('exactAmountPaisa must be a non-negative integer');
            exactAmountPaisa = n;
        }
        // Stage 117: optional ?userId=
        let userId;
        if (req.query['userId'] !== undefined && req.query['userId'] !== '') {
            userId = String(req.query['userId']);
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
                throw badRequest('userId must be a UUID');
            }
        }
        // Stage 131: createdAt window
        let since;
        if (req.query['since'] !== undefined && req.query['since'] !== '') {
            const d = new Date(String(req.query['since']));
            if (Number.isNaN(d.getTime()))
                throw badRequest('since must be a valid ISO date-time');
            since = d.toISOString();
        }
        let until;
        if (req.query['until'] !== undefined && req.query['until'] !== '') {
            const d = new Date(String(req.query['until']));
            if (Number.isNaN(d.getTime()))
                throw badRequest('until must be a valid ISO date-time');
            until = d.toISOString();
        }
        // Stage 141: optional orderId
        let orderId;
        if (req.query['orderId'] !== undefined && req.query['orderId'] !== '') {
            orderId = String(req.query['orderId']);
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
                throw badRequest('orderId must be a UUID');
            }
        }
        // Stage 515
        let excludeOrderId;
        if (!orderId &&
            req.query['excludeOrderId'] !== undefined &&
            req.query['excludeOrderId'] !== '') {
            excludeOrderId = String(req.query['excludeOrderId']);
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(excludeOrderId)) {
                throw badRequest('excludeOrderId must be a UUID');
            }
        }
        // Stage 159/212/272: providerPrefix / providerSuffix / excludeProvider
        const providerPrefix = !provider &&
            req.query['providerPrefix'] !== undefined &&
            req.query['providerPrefix'] !== ''
            ? String(req.query['providerPrefix']).slice(0, 32)
            : undefined;
        const providerSuffix = !provider &&
            !providerPrefix &&
            req.query['providerSuffix'] !== undefined &&
            req.query['providerSuffix'] !== ''
            ? String(req.query['providerSuffix']).slice(0, 32)
            : undefined;
        const excludeProvider = !provider &&
            req.query['excludeProvider'] !== undefined &&
            req.query['excludeProvider'] !== ''
            ? String(req.query['excludeProvider']).slice(0, 32)
            : undefined;
        // Stage 292
        const excludeProviderPrefix = !provider &&
            !excludeProvider &&
            req.query['excludeProviderPrefix'] !== undefined &&
            req.query['excludeProviderPrefix'] !== ''
            ? String(req.query['excludeProviderPrefix']).slice(0, 32)
            : undefined;
        // Stage 312
        const excludeProviderSuffix = !provider &&
            !excludeProvider &&
            !excludeProviderPrefix &&
            req.query['excludeProviderSuffix'] !== undefined &&
            req.query['excludeProviderSuffix'] !== ''
            ? String(req.query['excludeProviderSuffix']).slice(0, 32)
            : undefined;
        // Stage 372
        const excludeProviderContains = !provider &&
            !excludeProvider &&
            !excludeProviderPrefix &&
            !excludeProviderSuffix &&
            req.query['excludeProviderContains'] !== undefined &&
            req.query['excludeProviderContains'] !== ''
            ? String(req.query['excludeProviderContains']).slice(0, 32)
            : undefined;
        // Stage 432
        const providerContains = !provider &&
            !excludeProvider &&
            !excludeProviderPrefix &&
            !excludeProviderSuffix &&
            !excludeProviderContains &&
            req.query['providerContains'] !== undefined &&
            req.query['providerContains'] !== ''
            ? String(req.query['providerContains']).slice(0, 32)
            : undefined;
        // Stage 168
        const rawGw = String(req.query['hasGatewayTx'] ?? '').toLowerCase();
        let hasGatewayTx;
        if (rawGw === 'true' || rawGw === '1' || rawGw === 'yes')
            hasGatewayTx = true;
        else if (rawGw === 'false' || rawGw === '0' || rawGw === 'no')
            hasGatewayTx = false;
        // Stage 188/252
        const orderIdPrefix = !orderId &&
            !excludeOrderId &&
            req.query['orderIdPrefix'] !== undefined &&
            req.query['orderIdPrefix'] !== ''
            ? String(req.query['orderIdPrefix']).slice(0, 64)
            : undefined;
        const orderIdSuffix = !orderId &&
            !excludeOrderId &&
            !orderIdPrefix &&
            req.query['orderIdSuffix'] !== undefined &&
            req.query['orderIdSuffix'] !== ''
            ? String(req.query['orderIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 332
        const excludeOrderIdPrefix = !orderId &&
            !orderIdPrefix &&
            !orderIdSuffix &&
            req.query['excludeOrderIdPrefix'] !== undefined &&
            req.query['excludeOrderIdPrefix'] !== ''
            ? String(req.query['excludeOrderIdPrefix']).slice(0, 64)
            : undefined;
        // Stage 352
        const excludeOrderIdSuffix = !orderId &&
            !orderIdPrefix &&
            !orderIdSuffix &&
            !excludeOrderIdPrefix &&
            req.query['excludeOrderIdSuffix'] !== undefined &&
            req.query['excludeOrderIdSuffix'] !== ''
            ? String(req.query['excludeOrderIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 381
        const excludeOrderIdContains = !orderId &&
            !orderIdPrefix &&
            !orderIdSuffix &&
            !excludeOrderIdPrefix &&
            !excludeOrderIdSuffix &&
            req.query['excludeOrderIdContains'] !== undefined &&
            req.query['excludeOrderIdContains'] !== ''
            ? String(req.query['excludeOrderIdContains']).slice(0, 64)
            : undefined;
        // Stage 442
        const orderIdContains = !orderId &&
            !orderIdPrefix &&
            !orderIdSuffix &&
            !excludeOrderIdPrefix &&
            !excludeOrderIdSuffix &&
            !excludeOrderIdContains &&
            req.query['orderIdContains'] !== undefined &&
            req.query['orderIdContains'] !== ''
            ? String(req.query['orderIdContains']).slice(0, 64)
            : undefined;
        // Stage 192/242
        const userIdPrefix = !userId &&
            req.query['userIdPrefix'] !== undefined &&
            req.query['userIdPrefix'] !== ''
            ? String(req.query['userIdPrefix']).slice(0, 64)
            : undefined;
        const userIdSuffix = !userId &&
            !userIdPrefix &&
            req.query['userIdSuffix'] !== undefined &&
            req.query['userIdSuffix'] !== ''
            ? String(req.query['userIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 322
        const excludeUserId = !userId &&
            req.query['excludeUserId'] !== undefined &&
            req.query['excludeUserId'] !== ''
            ? String(req.query['excludeUserId']).slice(0, 64)
            : undefined;
        // Stage 382
        const excludeUserIdPrefix = !userId &&
            !userIdPrefix &&
            !excludeUserId &&
            req.query['excludeUserIdPrefix'] !== undefined &&
            req.query['excludeUserIdPrefix'] !== ''
            ? String(req.query['excludeUserIdPrefix']).slice(0, 64)
            : undefined;
        // Stage 392
        const excludeUserIdSuffix = !userId &&
            !userIdPrefix &&
            !userIdSuffix &&
            !excludeUserId &&
            !excludeUserIdPrefix &&
            req.query['excludeUserIdSuffix'] !== undefined &&
            req.query['excludeUserIdSuffix'] !== ''
            ? String(req.query['excludeUserIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 402
        const excludeUserIdContains = !userId &&
            !userIdPrefix &&
            !userIdSuffix &&
            !excludeUserId &&
            !excludeUserIdPrefix &&
            !excludeUserIdSuffix &&
            req.query['excludeUserIdContains'] !== undefined &&
            req.query['excludeUserIdContains'] !== ''
            ? String(req.query['excludeUserIdContains']).slice(0, 64)
            : undefined;
        // Stage 442
        const userIdContains = !userId &&
            !userIdPrefix &&
            !userIdSuffix &&
            !excludeUserId &&
            !excludeUserIdPrefix &&
            !excludeUserIdSuffix &&
            !excludeUserIdContains &&
            req.query['userIdContains'] !== undefined &&
            req.query['userIdContains'] !== ''
            ? String(req.query['userIdContains']).slice(0, 64)
            : undefined;
        // Stage 202/262
        // Stage 498
        const gatewayTxId = req.query['gatewayTxId'] !== undefined && req.query['gatewayTxId'] !== ''
            ? String(req.query['gatewayTxId']).slice(0, 64)
            : undefined;
        // Stage 504
        const excludeGatewayTxId = !gatewayTxId &&
            req.query['excludeGatewayTxId'] !== undefined &&
            req.query['excludeGatewayTxId'] !== ''
            ? String(req.query['excludeGatewayTxId']).slice(0, 64)
            : undefined;
        const gatewayTxIdPrefix = !gatewayTxId &&
            !excludeGatewayTxId &&
            req.query['gatewayTxIdPrefix'] !== undefined &&
            req.query['gatewayTxIdPrefix'] !== ''
            ? String(req.query['gatewayTxIdPrefix']).slice(0, 64)
            : undefined;
        const gatewayTxIdSuffix = !gatewayTxIdPrefix &&
            req.query['gatewayTxIdSuffix'] !== undefined &&
            req.query['gatewayTxIdSuffix'] !== ''
            ? String(req.query['gatewayTxIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 342
        const excludeGatewayTxIdPrefix = !gatewayTxIdPrefix &&
            !gatewayTxIdSuffix &&
            req.query['excludeGatewayTxIdPrefix'] !== undefined &&
            req.query['excludeGatewayTxIdPrefix'] !== ''
            ? String(req.query['excludeGatewayTxIdPrefix']).slice(0, 64)
            : undefined;
        // Stage 362
        const excludeGatewayTxIdSuffix = !gatewayTxIdPrefix &&
            !gatewayTxIdSuffix &&
            !excludeGatewayTxIdPrefix &&
            req.query['excludeGatewayTxIdSuffix'] !== undefined &&
            req.query['excludeGatewayTxIdSuffix'] !== ''
            ? String(req.query['excludeGatewayTxIdSuffix']).slice(0, 64)
            : undefined;
        // Stage 421
        const excludeGatewayTxIdContains = !gatewayTxIdPrefix &&
            !gatewayTxIdSuffix &&
            !excludeGatewayTxIdPrefix &&
            !excludeGatewayTxIdSuffix &&
            req.query['excludeGatewayTxIdContains'] !== undefined &&
            req.query['excludeGatewayTxIdContains'] !== ''
            ? String(req.query['excludeGatewayTxIdContains']).slice(0, 64)
            : undefined;
        // Stage 442
        const gatewayTxIdContains = !gatewayTxIdPrefix &&
            !gatewayTxIdSuffix &&
            !excludeGatewayTxIdPrefix &&
            !excludeGatewayTxIdSuffix &&
            !excludeGatewayTxIdContains &&
            req.query['gatewayTxIdContains'] !== undefined &&
            req.query['gatewayTxIdContains'] !== ''
            ? String(req.query['gatewayTxIdContains']).slice(0, 64)
            : undefined;
        const payments = await service.listPayments({
            ...(status ? { status } : {}),
            limit,
            offset,
            provider,
            sort,
            minAmountPaisa,
            maxAmountPaisa,
            exactAmountPaisa,
            userId,
            since,
            until,
            orderId,
            excludeOrderId,
            providerPrefix,
            hasGatewayTx,
            statusPrefix,
            orderIdPrefix,
            userIdPrefix,
            gatewayTxId,
            excludeGatewayTxId,
            gatewayTxIdPrefix,
            providerSuffix,
            statusSuffix,
            statusContains,
            updatedSince,
            updatedUntil,
            userIdSuffix,
            orderIdSuffix,
            excludeStatus,
            excludeStatusPrefix,
            excludeStatusSuffix,
            excludeStatusContains,
            gatewayTxIdSuffix,
            excludeProvider,
            excludeProviderPrefix,
            excludeProviderSuffix,
            excludeUserId,
            excludeOrderIdPrefix,
            excludeOrderIdSuffix,
            excludeOrderIdContains,
            excludeGatewayTxIdPrefix,
            excludeGatewayTxIdSuffix,
            excludeGatewayTxIdContains,
            providerContains,
            orderIdContains,
            userIdContains,
            gatewayTxIdContains,
            excludeProviderContains,
            excludeUserIdPrefix,
            excludeUserIdSuffix,
            excludeUserIdContains,
        });
        res.json(payments);
    }));
    paymentRoutes.get('/:id/refund-advice', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        if (!service.canRefundPayment(user))
            throw forbidden('Refund advice not allowed for this role');
        const id = req.params['id'];
        const payment = await service.getPayment(id);
        if (!payment)
            throw notFound('Payment');
        const advice = service.adviseRefund(payment, String(req.query['reason'] ?? 'Customer request'));
        res.json(advice);
    }));
    paymentRoutes.get('/by-order/:orderId', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        const orderId = req.params['orderId'];
        const payment = await service.getPaymentByOrderId(orderId);
        if (!payment || !service.canViewPayment(user, payment))
            throw notFound('Payment');
        res.json(payment);
    }));
    paymentRoutes.get('/:id', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        const id = req.params['id'];
        const payment = await service.getPayment(id);
        if (!payment || !service.canViewPayment(user, payment))
            throw notFound('Payment');
        res.json(payment);
    }));
    paymentRoutes.post('/:id/confirm', requireAuth, validate(confirmSchema), asyncHandler(async (req, res) => {
        if (deps.disableClientConfirm) {
            throw forbidden('Client-side confirm is disabled — payments are confirmed via the verified PSP webhook');
        }
        const user = req.user;
        const id = req.params['id'];
        const payment = await service.getPayment(id);
        if (!payment || !service.canViewPayment(user, payment))
            throw notFound('Payment');
        const { gatewayTxId } = req.body;
        const confirmed = await service.confirmPayment(id, gatewayTxId, user.sub, deps);
        if (!confirmed)
            throw notFound('Payment');
        res.json(confirmed);
    }));
    paymentRoutes.post('/:id/refund', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        if (!service.canRefundPayment(user))
            throw forbidden('Refund not allowed for this role');
        const id = req.params['id'];
        const payment = await service.markRefunded(id, user.sub, deps);
        res.json(payment);
    }));
    return paymentRoutes;
}
export const paymentRoutes = createPaymentRoutes();
//# sourceMappingURL=routes.js.map