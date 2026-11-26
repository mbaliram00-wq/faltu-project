import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { AppError, asyncHandler, badRequest, conflict, forbidden, notFound, unauthorized } from '@faltu/utils/error';
import * as service from './service.js';
import * as repo from './repository.js';
import { authorizeWebhook, type WebhookAuthInput } from './webhook-auth.js';
import { normalizeRefundWebhookBody, normalizeWebhookBody } from './webhook-payload.js';
import type { PaymentServiceDeps } from './service.js';

/** Same convention as POST /orders (order/src/routes.ts). */
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export type PaymentRouteDeps = PaymentServiceDeps & {
  /** Audit C2: disable the client-callable POST /:id/confirm when a real PSP
   * is configured — only the HMAC-verified webhook path may confirm. */
  disableClientConfirm?: boolean;
  /** Retired gateway callbacks must not mutate financial state in production. */
  disableLegacyWebhook?: boolean;
};

export function createPaymentRoutes(deps: PaymentRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `paymentRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const paymentRoutes: ReturnType<typeof Router> = Router();

  const checkoutSchema = z.object({
    orderId: z.string().uuid(),
    amountPaisa: z.number().int().positive().optional(),
    provider: z.literal('youpi').optional(),
    /** Opaque tokenized-card handle (mock PSP fingerprint seam for card velocity). */
    cardToken: z.string().min(6).max(200).optional(),
  });

  const confirmSchema = z.object({
    gatewayTxId: z.string().min(1),
  });

  /** Stage 1 R7 — support-role refunds must name the support case that authorizes them. */
  const refundSchema = z.object({
    caseId: z.string().uuid().optional(),
  });

  const refundListSchema = z.object({
    status: z.enum(['PENDING', 'PROCESSED', 'FAILED']).optional(),
    orderId: z.string().uuid().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    take: z.coerce.number().int().min(1).max(500).optional(),
  });

  // Capability discovery is read-only and conveys no financial authority.
  paymentRoutes.get('/methods', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ cod: true, upi: { available: !!deps.youpi, provider: 'youpi', mode: 'sandbox' } });
  });

  paymentRoutes.post('/checkout', requireAuth, validate(checkoutSchema), asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string } | undefined;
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
    const { payment, replayed, youpi } = await service.createCheckout(input, deps);
    res.status(replayed ? 200 : 201).json({
      ...payment,
      ...(youpi ? { youpi } : {}),
    });
  }));

  // Experimental, signed YouPI notifications never grant payment authority.
  // OBSERVED_SUCCESS, SUCCESS, MANUAL_REVIEW and even RECONCILED are advisory:
  // Faltu requires independently verified official bank settlement evidence.
  paymentRoutes.post('/youpi/webhook', asyncHandler(async (req, res) => {
    if (!deps.youpi) throw notFound('YouPI webhook');
    const raw = (req as unknown as { rawBody?: Buffer }).rawBody?.toString('utf8');
    const signature = req.headers['x-gateway-signature'];
    const v2Signature = req.headers['x-gateway-signature-v2'];
    const timestamp = req.headers['x-gateway-timestamp'];
    const deliveryId = req.headers['x-gateway-delivery-id'];
    const gatewayEvent = req.headers['x-gateway-event'];
    let event;
    try {
      event = deps.youpi.verifyWebhook(
        raw ?? '',
        typeof signature === 'string' ? signature : undefined,
        {
          signatureV2: typeof v2Signature === 'string' ? v2Signature : undefined,
          timestamp: typeof timestamp === 'string' ? timestamp : undefined,
          deliveryId: typeof deliveryId === 'string' ? deliveryId : undefined,
          event: typeof gatewayEvent === 'string' ? gatewayEvent : undefined,
        },
      );
    } catch {
      throw unauthorized('Invalid YouPI webhook');
    }
    const payment = await repo.findById(event.orderId);
    if (!payment || payment.provider !== 'youpi') throw notFound('YouPI payment');
    if (String(event.amountPaise) !== String(payment.amountPaisa) || event.currency !== 'INR') {
      throw badRequest('YouPI webhook amount or currency does not match internal payment');
    }
    // The callback's signed orderId is our internal Payment.id; its paymentId
    // must independently equal the provider session we durably linked during
    // checkout. A webhook that raced the DB link is retryable, not authoritative.
    if (!payment.youpiPaymentId) {
      throw new AppError(503, 'YOUPI_SESSION_NOT_LINKED', 'YouPI checkout session is not yet linked; retry');
    }
    if (payment.youpiPaymentId !== event.paymentId) {
      throw conflict('YouPI webhook session does not match internal payment', {
        code: 'YOUPI_SESSION_MISMATCH',
      });
    }
    // Persist before acknowledging: if PostgreSQL is down, fail instead of
    // losing a signed callback. This inbox has NO financial authority.
    const { duplicate } = await repo.recordYoupiWebhookDelivery({
      paymentId: payment.id,
      gatewayPaymentId: event.paymentId,
      eventName: event.event,
      rawBody: raw ?? '',
      ...(event.deliveryId ? { deliveryId: event.deliveryId } : {}),
    });
    res.status(202).json({
      received: true,
      duplicate,
      confirmed: false,
      paymentStatus: payment.status,
      requiresBankReview: true,
    });
  }));

  // Static paths before /:id — body may be Stage 1 flat or Razorpay-like envelope
  paymentRoutes.post('/webhook', asyncHandler(async (req, res) => {
    if (deps.disableLegacyWebhook) throw notFound('Legacy PSP webhook');
    const sharedSecret = (req.headers['x-webhook-secret'] as string | undefined) ?? undefined;
    const razorpaySignature =
      (req.headers['x-razorpay-signature'] as string | undefined) ?? undefined;
    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody?.toString('utf8');
    // Authenticate the exact raw body before trusting the event name or
    // acknowledging an event that this payment handler does not process.
    const authInput: WebhookAuthInput = { sharedSecret, razorpaySignature, rawBody };
    if (razorpaySignature && deps.razorpay) {
      const ok = deps.razorpay.verifyWebhookSignature(rawBody ?? '', razorpaySignature);
      if (!ok) throw unauthorized('Invalid webhook authentication');
      authInput.preVerified = true;
    } else if (!authorizeWebhook(deps.webhookSecret, authInput, deps.razorpayWebhookSecret)) {
      throw unauthorized('Invalid webhook authentication');
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : undefined;
    const hasEvent = Boolean(body && Object.prototype.hasOwnProperty.call(body, 'event'));
    if (hasEvent && typeof body?.['event'] !== 'string') {
      throw badRequest('Webhook event must be a string');
    }
    if (hasEvent && !(body?.['event'] as string).trim()) {
      throw badRequest('Webhook event must not be empty');
    }
    const event = typeof body?.['event'] === 'string' ? body['event'] : '';
    // Refund callbacks reconcile an existing ledger row by provider refund id,
    // payment id, and paise amount. Unknown/mismatched rows return non-2xx so
    // the PSP can retry instead of silently losing a callback.
    if (event === 'refund.processed' || event === 'refund.failed') {
      const refund = normalizeRefundWebhookBody(req.body);
      if (!refund) {
        throw badRequest('Refund webhook must include a matching event and payload.refund.entity');
      }
      const result = await service.reconcileRefundFromWebhook(
        {
          pspRefundId: refund.pspRefundId,
          paymentGatewayTxId: refund.gatewayTxId,
          amountPaisa: refund.amountPaisa,
          status: refund.status,
          ...(refund.refundIdempotencyKey
            ? { refundIdempotencyKey: refund.refundIdempotencyKey }
            : {}),
        },
        authInput,
        deps,
      );
      res.status(200).json({ ...result, event: refund.event });
      return;
    }

    // Only payment captures and payment failures change the payment state.
    // In particular, refund.failed must never be treated as payment.failed,
    // and payment.authorized is not proof of capture. Acknowledge authenticated
    // out-of-scope provider events to stop retry storms without money mutations.
    if (event && event !== 'payment.captured' && event !== 'payment.failed') {
      res.status(200).json({ received: true, ignored: true, event, reason: 'UNSUPPORTED_EVENT' });
      return;
    }

    const normalized = normalizeWebhookBody(req.body);
    if (!normalized) {
      throw badRequest(
        'Webhook body must be { paymentId, gatewayTxId } or a Razorpay payment event with order_id',
      );
    }

    // Resolve the internal payment by durable provider-order correlation.
    // Provider notes payment id is optional diagnostic metadata only.
    let paymentId = normalized.paymentId;
    if (!paymentId) {
      if (!normalized.razorpayOrderId) {
        throw badRequest('Webhook must include paymentId or a Razorpay order_id');
      }
      const correlated = await repo.findByRazorpayOrderId(normalized.razorpayOrderId);
      if (!correlated) throw notFound('Payment');
      paymentId = correlated.id;
    }

    const payment = await repo.findById(paymentId);
    if (!payment) throw notFound('Payment');

    // Provider-order correlation and ownership checks.
    if (normalized.razorpayOrderId && payment.razorpayOrderId !== normalized.razorpayOrderId) {
      throw conflict('Razorpay order does not match internal payment', {
        code: 'RAZORPAY_ORDER_MISMATCH',
        paymentId,
      });
    }
    if (normalized.razorpayOrderId && payment.provider !== 'razorpay') {
      throw forbidden('Payment provider does not support Razorpay correlation');
    }
    if (normalized.amountPaisa !== undefined && normalized.amountPaisa !== payment.amountPaisa) {
      throw badRequest('Webhook amount does not match internal payment', {
        code: 'AMOUNT_MISMATCH',
        expected: payment.amountPaisa,
        received: normalized.amountPaisa,
      });
    }
    if (normalized.currency && normalized.currency !== 'INR') {
      throw badRequest('Webhook currency does not match internal payment', {
        code: 'CURRENCY_MISMATCH',
        received: normalized.currency,
      });
    }
    if (normalized.providerStatus) {
      const event = normalized.event;
      if (event === 'payment.captured' && normalized.providerStatus !== 'captured') {
        throw badRequest('Payment entity status does not match captured event');
      }
      if (event === 'payment.failed' && normalized.providerStatus !== 'failed') {
        throw badRequest('Payment entity status does not match failed event');
      }
    }
    if (normalized.event === 'payment.captured' && normalized.captured === false) {
      throw badRequest('Payment entity is not captured');
    }

    // Stage 1 flat bodies omit event and keep their historical confirm behavior.
    const normalizedEvent = typeof normalized.event === 'string' ? normalized.event : '';
    const isFailure = normalizedEvent === 'payment.failed';
    const confirmed = isFailure
      ? await service.markFailedFromWebhook(paymentId, normalized.gatewayTxId, authInput, deps)
      : await service.confirmFromWebhook(paymentId, normalized.gatewayTxId, authInput, deps);
    res.json(confirmed);
  }));

  paymentRoutes.get('/', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    if (!service.canListPayments(user)) throw forbidden('Payment list not allowed for this role');
    const status = req.query['status'] ? String(req.query['status']) : undefined;
    if (status && !['PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'].includes(status)) {
      throw badRequest(`Invalid payment status: ${status}`);
    }
    // Stage 172/222
    const statusPrefix =
      !status &&
      req.query['statusPrefix'] !== undefined &&
      req.query['statusPrefix'] !== ''
        ? String(req.query['statusPrefix']).slice(0, 32)
        : undefined;
    const statusSuffix =
      !status &&
      !statusPrefix &&
      req.query['statusSuffix'] !== undefined &&
      req.query['statusSuffix'] !== ''
        ? String(req.query['statusSuffix']).slice(0, 32)
        : undefined;
    // Stage 462
    const statusContains =
      !status &&
      !statusPrefix &&
      !statusSuffix &&
      req.query['statusContains'] !== undefined &&
      req.query['statusContains'] !== ''
        ? String(req.query['statusContains']).slice(0, 32)
        : undefined;
    // Stage 261
    let excludeStatus: string | undefined;
    if (
      !status &&
      req.query['excludeStatus'] !== undefined &&
      req.query['excludeStatus'] !== ''
    ) {
      excludeStatus = String(req.query['excludeStatus']);
      if (!['PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'].includes(excludeStatus)) {
        throw badRequest(`Invalid excludeStatus: ${excludeStatus}`);
      }
    }
    // Stage 302
    const excludeStatusPrefix =
      !status &&
      !excludeStatus &&
      req.query['excludeStatusPrefix'] !== undefined &&
      req.query['excludeStatusPrefix'] !== ''
        ? String(req.query['excludeStatusPrefix']).slice(0, 32)
        : undefined;
    // Stage 488
    const excludeStatusSuffix =
      !status &&
      !excludeStatus &&
      !excludeStatusPrefix &&
      req.query['excludeStatusSuffix'] !== undefined &&
      req.query['excludeStatusSuffix'] !== ''
        ? String(req.query['excludeStatusSuffix']).slice(0, 32)
        : undefined;
    // Stage 471
    const excludeStatusContains =
      !status &&
      !statusContains &&
      !excludeStatus &&
      !excludeStatusPrefix &&
      !excludeStatusSuffix &&
      req.query['excludeStatusContains'] !== undefined &&
      req.query['excludeStatusContains'] !== ''
        ? String(req.query['excludeStatusContains']).slice(0, 32)
        : undefined;
    // Stage 232
    let updatedSince: string | undefined;
    if (req.query['updatedSince'] !== undefined && req.query['updatedSince'] !== '') {
      const d = new Date(String(req.query['updatedSince']));
      if (Number.isNaN(d.getTime())) throw badRequest('updatedSince must be a valid ISO date-time');
      updatedSince = d.toISOString();
    }
    let updatedUntil: string | undefined;
    if (req.query['updatedUntil'] !== undefined && req.query['updatedUntil'] !== '') {
      const d = new Date(String(req.query['updatedUntil']));
      if (Number.isNaN(d.getTime())) throw badRequest('updatedUntil must be a valid ISO date-time');
      updatedUntil = d.toISOString();
    }
    // Stage 83: limit + offset
    let limit: number | undefined;
    if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
      const n = Number(req.query['limit']);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        throw badRequest('limit must be an integer 1–200');
      }
      limit = n;
    }
    let offset: number | undefined;
    if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
      const n = Number(req.query['offset']);
      if (!Number.isInteger(n) || n < 0 || n > 10_000) {
        throw badRequest('offset must be an integer 0–10000');
      }
      offset = n;
    }
    // Stage 90: provider filter
    const provider =
      req.query['provider'] !== undefined && req.query['provider'] !== ''
        ? String(req.query['provider']).slice(0, 32)
        : undefined;
    // Stage 94: sort
    let sort:
      | 'created_asc'
      | 'created_desc'
      | 'amount_asc'
      | 'amount_desc'
      | 'status_asc'
      | 'status_desc'
      | 'provider_asc'
      | 'provider_desc'
      | 'userId_asc'
      | 'userId_desc'
      | 'orderId_asc'
      | 'orderId_desc'
      | 'gatewayTxId_asc'
      | 'gatewayTxId_desc'
      | undefined;
    if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
      const s = String(req.query['sort']);
      if (
        s !== 'created_asc' &&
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
      s !== 'gatewayTxId_desc'
      ) {
        throw badRequest(
          'sort must be created_asc, created_desc, amount_asc, amount_desc, status_asc, status_desc, provider_asc, provider_desc, userId_asc, userId_desc, orderId_asc, orderId_desc, gatewayTxId_asc, or gatewayTxId_desc',
        );
      }
      sort = s;
    }
    // Stage 108: amount bounds
    let minAmountPaisa: number | undefined;
    if (req.query['minAmountPaisa'] !== undefined && req.query['minAmountPaisa'] !== '') {
      const n = Number(req.query['minAmountPaisa']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('minAmountPaisa must be a non-negative integer');
      }
      minAmountPaisa = n;
    }
    let maxAmountPaisa: number | undefined;
    if (req.query['maxAmountPaisa'] !== undefined && req.query['maxAmountPaisa'] !== '') {
      const n = Number(req.query['maxAmountPaisa']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('maxAmountPaisa must be a non-negative integer');
      }
      maxAmountPaisa = n;
    }
    if (
      minAmountPaisa !== undefined &&
      maxAmountPaisa !== undefined &&
      minAmountPaisa > maxAmountPaisa
    ) {
      throw badRequest('minAmountPaisa must be ≤ maxAmountPaisa');
    }
    // Stage 532
    let exactAmountPaisa: number | undefined;
    if (req.query['exactAmountPaisa'] !== undefined && req.query['exactAmountPaisa'] !== '') {
      const n = Number(req.query['exactAmountPaisa']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('exactAmountPaisa must be a non-negative integer');
      exactAmountPaisa = n;
    }
    // Stage 117: optional ?userId=
    let userId: string | undefined;
    if (req.query['userId'] !== undefined && req.query['userId'] !== '') {
      userId = String(req.query['userId']);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          userId,
        )
      ) {
        throw badRequest('userId must be a UUID');
      }
    }
    // Stage 131: createdAt window
    let since: string | undefined;
    if (req.query['since'] !== undefined && req.query['since'] !== '') {
      const d = new Date(String(req.query['since']));
      if (Number.isNaN(d.getTime())) throw badRequest('since must be a valid ISO date-time');
      since = d.toISOString();
    }
    let until: string | undefined;
    if (req.query['until'] !== undefined && req.query['until'] !== '') {
      const d = new Date(String(req.query['until']));
      if (Number.isNaN(d.getTime())) throw badRequest('until must be a valid ISO date-time');
      until = d.toISOString();
    }
    // Stage 141: optional orderId
    let orderId: string | undefined;
    if (req.query['orderId'] !== undefined && req.query['orderId'] !== '') {
      orderId = String(req.query['orderId']);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          orderId,
        )
      ) {
        throw badRequest('orderId must be a UUID');
      }
    }
    // Stage 515
    let excludeOrderId: string | undefined;
    if (
      !orderId &&
      req.query['excludeOrderId'] !== undefined &&
      req.query['excludeOrderId'] !== ''
    ) {
      excludeOrderId = String(req.query['excludeOrderId']);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          excludeOrderId,
        )
      ) {
        throw badRequest('excludeOrderId must be a UUID');
      }
    }
    // Stage 159/212/272: providerPrefix / providerSuffix / excludeProvider
    const providerPrefix =
      !provider &&
      req.query['providerPrefix'] !== undefined &&
      req.query['providerPrefix'] !== ''
        ? String(req.query['providerPrefix']).slice(0, 32)
        : undefined;
    const providerSuffix =
      !provider &&
      !providerPrefix &&
      req.query['providerSuffix'] !== undefined &&
      req.query['providerSuffix'] !== ''
        ? String(req.query['providerSuffix']).slice(0, 32)
        : undefined;
    const excludeProvider =
      !provider &&
      req.query['excludeProvider'] !== undefined &&
      req.query['excludeProvider'] !== ''
        ? String(req.query['excludeProvider']).slice(0, 32)
        : undefined;
    // Stage 292
    const excludeProviderPrefix =
      !provider &&
      !excludeProvider &&
      req.query['excludeProviderPrefix'] !== undefined &&
      req.query['excludeProviderPrefix'] !== ''
        ? String(req.query['excludeProviderPrefix']).slice(0, 32)
        : undefined;
    // Stage 312
    const excludeProviderSuffix =
      !provider &&
      !excludeProvider &&
      !excludeProviderPrefix &&
      req.query['excludeProviderSuffix'] !== undefined &&
      req.query['excludeProviderSuffix'] !== ''
        ? String(req.query['excludeProviderSuffix']).slice(0, 32)
        : undefined;
    // Stage 372
    const excludeProviderContains =
      !provider &&
      !excludeProvider &&
      !excludeProviderPrefix &&
      !excludeProviderSuffix &&
      req.query['excludeProviderContains'] !== undefined &&
      req.query['excludeProviderContains'] !== ''
        ? String(req.query['excludeProviderContains']).slice(0, 32)
        : undefined;
    // Stage 432
    const providerContains =
      !provider &&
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
    let hasGatewayTx: boolean | undefined;
    if (rawGw === 'true' || rawGw === '1' || rawGw === 'yes') hasGatewayTx = true;
    else if (rawGw === 'false' || rawGw === '0' || rawGw === 'no') hasGatewayTx = false;
    // Stage 188/252
    const orderIdPrefix =
      !orderId &&
      !excludeOrderId &&
      req.query['orderIdPrefix'] !== undefined &&
      req.query['orderIdPrefix'] !== ''
        ? String(req.query['orderIdPrefix']).slice(0, 64)
        : undefined;
    const orderIdSuffix =
      !orderId &&
      !excludeOrderId &&
      !orderIdPrefix &&
      req.query['orderIdSuffix'] !== undefined &&
      req.query['orderIdSuffix'] !== ''
        ? String(req.query['orderIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 332
    const excludeOrderIdPrefix =
      !orderId &&
      !orderIdPrefix &&
      !orderIdSuffix &&
      req.query['excludeOrderIdPrefix'] !== undefined &&
      req.query['excludeOrderIdPrefix'] !== ''
        ? String(req.query['excludeOrderIdPrefix']).slice(0, 64)
        : undefined;
    // Stage 352
    const excludeOrderIdSuffix =
      !orderId &&
      !orderIdPrefix &&
      !orderIdSuffix &&
      !excludeOrderIdPrefix &&
      req.query['excludeOrderIdSuffix'] !== undefined &&
      req.query['excludeOrderIdSuffix'] !== ''
        ? String(req.query['excludeOrderIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 381
    const excludeOrderIdContains =
      !orderId &&
      !orderIdPrefix &&
      !orderIdSuffix &&
      !excludeOrderIdPrefix &&
      !excludeOrderIdSuffix &&
      req.query['excludeOrderIdContains'] !== undefined &&
      req.query['excludeOrderIdContains'] !== ''
        ? String(req.query['excludeOrderIdContains']).slice(0, 64)
        : undefined;
    // Stage 442
    const orderIdContains =
      !orderId &&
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
    const userIdPrefix =
      !userId &&
      req.query['userIdPrefix'] !== undefined &&
      req.query['userIdPrefix'] !== ''
        ? String(req.query['userIdPrefix']).slice(0, 64)
        : undefined;
    const userIdSuffix =
      !userId &&
      !userIdPrefix &&
      req.query['userIdSuffix'] !== undefined &&
      req.query['userIdSuffix'] !== ''
        ? String(req.query['userIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 322
    const excludeUserId =
      !userId &&
      req.query['excludeUserId'] !== undefined &&
      req.query['excludeUserId'] !== ''
        ? String(req.query['excludeUserId']).slice(0, 64)
        : undefined;
    // Stage 382
    const excludeUserIdPrefix =
      !userId &&
      !userIdPrefix &&
      !excludeUserId &&
      req.query['excludeUserIdPrefix'] !== undefined &&
      req.query['excludeUserIdPrefix'] !== ''
        ? String(req.query['excludeUserIdPrefix']).slice(0, 64)
        : undefined;
    // Stage 392
    const excludeUserIdSuffix =
      !userId &&
      !userIdPrefix &&
      !userIdSuffix &&
      !excludeUserId &&
      !excludeUserIdPrefix &&
      req.query['excludeUserIdSuffix'] !== undefined &&
      req.query['excludeUserIdSuffix'] !== ''
        ? String(req.query['excludeUserIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 402
    const excludeUserIdContains =
      !userId &&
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
    const userIdContains =
      !userId &&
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
    const gatewayTxId =
      req.query['gatewayTxId'] !== undefined && req.query['gatewayTxId'] !== ''
        ? String(req.query['gatewayTxId']).slice(0, 64)
        : undefined;
    // Stage 504
    const excludeGatewayTxId =
      !gatewayTxId &&
      req.query['excludeGatewayTxId'] !== undefined &&
      req.query['excludeGatewayTxId'] !== ''
        ? String(req.query['excludeGatewayTxId']).slice(0, 64)
        : undefined;
    const gatewayTxIdPrefix =
      !gatewayTxId &&
      !excludeGatewayTxId &&
      req.query['gatewayTxIdPrefix'] !== undefined &&
      req.query['gatewayTxIdPrefix'] !== ''
        ? String(req.query['gatewayTxIdPrefix']).slice(0, 64)
        : undefined;
    const gatewayTxIdSuffix =
      !gatewayTxIdPrefix &&
      req.query['gatewayTxIdSuffix'] !== undefined &&
      req.query['gatewayTxIdSuffix'] !== ''
        ? String(req.query['gatewayTxIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 342
    const excludeGatewayTxIdPrefix =
      !gatewayTxIdPrefix &&
      !gatewayTxIdSuffix &&
      req.query['excludeGatewayTxIdPrefix'] !== undefined &&
      req.query['excludeGatewayTxIdPrefix'] !== ''
        ? String(req.query['excludeGatewayTxIdPrefix']).slice(0, 64)
        : undefined;
    // Stage 362
    const excludeGatewayTxIdSuffix =
      !gatewayTxIdPrefix &&
      !gatewayTxIdSuffix &&
      !excludeGatewayTxIdPrefix &&
      req.query['excludeGatewayTxIdSuffix'] !== undefined &&
      req.query['excludeGatewayTxIdSuffix'] !== ''
        ? String(req.query['excludeGatewayTxIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 421
    const excludeGatewayTxIdContains =
      !gatewayTxIdPrefix &&
      !gatewayTxIdSuffix &&
      !excludeGatewayTxIdPrefix &&
      !excludeGatewayTxIdSuffix &&
      req.query['excludeGatewayTxIdContains'] !== undefined &&
      req.query['excludeGatewayTxIdContains'] !== ''
        ? String(req.query['excludeGatewayTxIdContains']).slice(0, 64)
        : undefined;
    // Stage 442
    const gatewayTxIdContains =
      !gatewayTxIdPrefix &&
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
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    if (!service.canRefundPayment(user)) throw forbidden('Refund advice not allowed for this role');
    const id = req.params['id'] as string;
    const payment = await service.getPayment(id);
    if (!payment) throw notFound('Payment');
    const advice = service.adviseRefund(payment, String(req.query['reason'] ?? 'Customer request'));
    res.json(advice);
  }));

  paymentRoutes.get('/by-order/:orderId', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    const orderId = req.params['orderId'] as string;
    const payment = await service.getPaymentByOrderId(orderId);
    if (!payment || !service.canViewPayment(user, payment)) throw notFound('Payment');
    res.json(payment);
  }));

  // Refund ledger (Stage 1 R4) — staff list + finance rollup. Registered in the
  // static block: GET /:id would otherwise swallow '/refunds'.
  paymentRoutes.get('/refunds', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    const q = refundListSchema.parse(req.query);
    const { refunds, summary } = await service.listRefunds(user, {
      status: q.status,
      orderId: q.orderId,
      from: q.from,
      to: q.to,
      take: q.take,
    });
    res.json({ refunds, summary });
  }));

  paymentRoutes.get('/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    const id = req.params['id'] as string;
    const payment = await service.getPayment(id);
    if (!payment || !service.canViewPayment(user, payment)) throw notFound('Payment');
    res.json(payment);
  }));

  paymentRoutes.post('/:id/confirm', requireAuth, validate(confirmSchema), asyncHandler(async (req, res) => {
    if (deps.disableClientConfirm) {
      throw forbidden('Client-side confirm is disabled — payments are confirmed via the verified PSP webhook');
    }
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    const id = req.params['id'] as string;
    const payment = await service.getPayment(id);
    if (!payment || !service.canViewPayment(user, payment)) throw notFound('Payment');
    const { gatewayTxId } = req.body as z.infer<typeof confirmSchema>;
    const confirmed = await service.confirmPayment(id, gatewayTxId, user.sub, deps);
    if (!confirmed) throw notFound('Payment');
    res.json(confirmed);
  }));

  paymentRoutes.post('/:id/refund', requireAuth, validate(refundSchema), asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as { sub: string; role: string };
    if (!service.canRefundPayment(user)) throw forbidden('Refund not allowed for this role');
    const id = req.params['id'] as string;
    const caseId = req.body?.caseId as string | undefined;
    if (caseId && user.role !== 'support') {
      throw forbidden('Only Support may attach a refund case to a manual refund');
    }
    if (user.role === 'support' && !caseId) {
      throw forbidden('Support refunds require a linked support case (caseId)');
    }
    if (caseId && !deps.supportRefunds) {
      throw forbidden('Support refund authorization is not configured');
    }

    // markRefunded reserves the case-linked PENDING ledger claim under the
    // Support case lock, calls the PSP outside that transaction, then reacquires
    // the lock to write the durable case audit note.
    const payment = await service.markRefunded(
      id,
      user.sub,
      deps,
      undefined,
      caseId ? `Support case ${caseId}` : undefined,
      caseId,
    );
    res.json(payment);
  }));

  return paymentRoutes;
}

export const paymentRoutes: ReturnType<typeof Router> = createPaymentRoutes();
