import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit, { ipKeyGenerator, MemoryStore, type Store } from 'express-rate-limit';
import helmet from 'helmet';
import RedisStore from 'rate-limit-redis';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv, getCorsOrigins } from '@faltu/utils/env';
import { logger } from '@faltu/utils/logger';
import { runWithRedisJobLease, RELEASE_JOB_LEASE_SCRIPT } from './redis-job-lease.js';
import { createBackgroundJobs } from './background-jobs.js';
import { incCounter, observeDuration, renderMetrics, setGauge, recordHttpRequest, httpErrorSnapshot } from './metrics.js';
import { createOrderStatusReaction } from './order-reactions.js';
import { reserveWithFallback, whenStocked } from './fulfilment.js';
import { apiVersionMiddleware } from './versioning.js';
import { requestLogRoute, resolveCorrelationId } from './request-observability.js';
import { ordersListFork } from './versioned-handlers.js';
import { assertCheckoutStoreCityMatch, resolveCheckoutStoreCity } from './checkout-store-city.js';
import { resolveDirectOrderPricing as resolveLegacyDirectOrderPricing } from './direct-order-pricing.js';
import {
  parseOrderEventsCursor,
  serializeOrderEventsCursor,
  orderEventsKeysetWhere,
} from './order-events-cursor.js';
import { expressAuth, requireAuth, requireRole, requireUnrestricted, createSession, resolveSession, resolveSessionFamily, revokeSession, updateSession, STORE_SCOPED_ROLES, type SessionKv } from '@faltu/utils/auth';
import { forbidden } from '@faltu/utils/error';
import {
  acceptedRoles,
  bumpPhoneLimit,
  checkOtp,
  classifyStaffAssignment,
  staffAssignmentAllowsAuthentication,
  decideOtpIdentity,
  issueOtp,
  issueRefreshToken,
  otpChallengeKey,
  legacyPhoneVariants,
  normalizePhone,
  OTP_LIMITS,
  OTP_POLICY,
  devLoginEnabled,
  otpGlobalSendKey,
  otpSendKey,
  otpResendKey,
  otpVerifyKey,
  refreshRoleMatches,
  verifyRefreshToken,
} from './auth-otp.js';
import {
  createPartnerOutlet,
  createPartnerWithStore,
  listPartnerOutlets,
  pendingKey,
  readPendingPartner,
  startPartnerRegistration,
  type PartnerPrisma,
} from './auth-partner.js';
import { accountVerdict, partnerAssignmentAllowsAuthentication } from './auth-account.js';
import { revocationGuard, isSessionRevoked, revokeSession as revokeSessionFamily } from './auth-revoke.js';
import { deleteBuyerAccount } from './account-delete.js';
import { requireDpop } from '@faltu/utils/dpop';
import { assertOtpSmsAvailable, sendOtpSmsWebhook } from './sms-delivery.js';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError, asyncHandler, badRequest, notFound } from '@faltu/utils/error';
import { validateEventBatch } from '@faltu/analytics';
import { activeOrdersByStatus, orderVelocity, slaBreaches, moneyExceptions, SLA_STUCK_STATUSES } from './ops-dashboard.js';
import { prisma } from '@faltu/db';
import {
  createOrderRoutes,
  createOrder,
  claimCheckoutOrder,
  commitCheckoutOrder,
  releaseCheckoutOrder,
  recoverCheckoutOrder,
  lookupCommittedCheckoutOrder,
  quoteOrderPricing,
  getOrder,
  listOrders,
  transitionOrder,
  reconcileCommittedStockEffects,
  requestReturn,
  completeReturn,
  rejectOrder,
  cancelReturnRequest,
  advanceToPaymentConfirmed,
  listOrderEvents,
  advanceToRefunded,
  advanceToSettled,
  cancelOrder,
  expireUnacceptedOrders,
  readStoreRating,
  readRating,
  saveRating,
  RATEABLE_STATUSES,
  buildStoreReport,
  buildTodayOpsSummary,
  startOfLocalDay,
  buyerOrderCounts,
  topProducts,
  type StoreReport,
} from '@faltu/modules/order';
import { dietaryRerank, llmRankReorder } from '@faltu/modules/order';
import {
  countGrocerySubstitutionWindow,
  SUBSTITUTION_WINDOW_MS,
} from '@faltu/modules/order';
import {
  createPaymentRoutes,
  syncAmountToOrderTotal,
  getPaymentByOrderId,
  markRefunded,
  assertSupportRefundCaseAllowed,
  type SupportRefundGate,
  mockCardFingerprint,
  createYoupiProvider,
  type RazorpayProvider,
  type YoupiProvider,
} from '@faltu/modules/payment';
import {
  createInventoryRoutes,
  canManageStore,
  reserveLines,
  promoteLines,
  reserveCheckoutLines,
  reserveOrderLines,
  swapOrderStockInTransaction,
  softReserveLines,
  releaseSoftLines,
  releaseLines,
  consumeLines,
  restockLines,
  listStoreLevels,
  expireSoftReservations,
  SOFT_HOLD_MS,
} from '@faltu/modules/inventory';
import {
  createNotificationRoutes,
  createSmartChannelProviders,
  filterChannelsFor,
  createNotifier,
  deviceTokenOf,
  deleteDeviceTokenOf,
  getPreference,
} from '@faltu/modules/notification';
import type { OrderServiceDeps } from '@faltu/modules/order';
import { processRefundOrderSideEffects } from './refund-order-outbox-worker.js';
import { createDispatchRoutes, createOffers, currentSurgeStatus, zoneSurgeStatus, precomputeZoneSurgeCache, getRiderLocation, getAssignment, createHttpWeatherProvider, reofferStuckOrders, reconcileStalledAssignments, sweepOfflineDeliveries, createExotelLeadAssistAllocator, deallocateExotelLeadAssistAllocation, normalizeIndiaE164, isValidMaskedIndiaNumber, isMaskedContactOrderStatus } from '@faltu/modules/dispatch';
import type { DispatchSignal } from '@faltu/modules/dispatch';
import { latLngToCell, cellToLatLng } from 'h3-js';
import { haversineKm } from '@faltu/utils/geo';
import { createDarkStoreRoutes } from '@faltu/modules/darkstore';
import { createSupplierRoutes } from '@faltu/modules/supplier';
import { createAdsRoutes } from '@faltu/modules/ads';
import { createEtaProvider, createDetailedEtaProvider } from '@faltu/modules/eta';
import {
  createComplianceRoutes,
  accrueDelivery,
  getStoreState,
} from '@faltu/modules/compliance';
import { createReturnRoutes, countStuckReturns } from '@faltu/modules/returns';
import { createSupportRoutes } from '@faltu/modules/support';
import {
  SUPPORT_INTENTS,
  withSupportRefundCaseAuthorization,
  getCase,
} from '@faltu/modules/support';
import { classifyTicket, topTicketIntent } from '@faltu/modules/moderation';
import { createPayoutSettlementRoutes } from '@faltu/modules/payout-settlement';
import { createCatalogRoutes, searchProducts, assertRestaurantProductsSellable } from '@faltu/modules/catalog';
import { createSparkRoutes, type SparkDeps } from './spark-routes.js';
import { createAiRoutes, createAssistantRoutes, type AiDeps } from './ai-routes.js';
import { MapMatchService, MatchWindow, WINDOW_MIN_FIXES, mapMatchRoutes } from '@faltu/modules/map-match';
import {
  IMAGE_UUID_RE,
  ImageService,
  diskImageStorage,
  imageRoutes,
  storeImage,
  type ImageEncoder,
} from '@faltu/modules/images';
import {
  createBusProducer,
  createBusConsumer,
  createBusEmitter,
  createAnalyticsEmitter,
  BUS_TOPIC,
  ANALYTICS_TOPIC,
} from '@faltu/modules/event-bus';
import { cardVelocityScore, evaluateOrderFraud, buildTier3Prompt, parseLlmAdvisory, type Tier3Context, type LlmAdvisoryOutput } from '@faltu/modules/risk-engine';
import { pushWindowItem, windowItems, windowItemsSince } from '@faltu/utils/window-kv';
import type { DeviceEvent, VelocityKv } from '@faltu/modules/risk-engine';
import { AiGateway, OllamaProvider } from '@faltu/ai-gateway';
import { recordAiCall, aiCostSnapshot } from './ai-costs.js';
import {
  createCartRoutes,
  createFavoritesRoutes,
  configureCartKv,
  configureFavoritesKv,
  configurePinKv,
  configurePinBookKv,
} from '@faltu/modules/cart';
import {
  createConfigRoutes,
  getCity,
  listCities,
  isFlagEnabled,
  isOpenAt,
  checkServiceability,
  getPromo,
  storeGeoOf,
  resetFlagCache,
  FLAG_INVALIDATE_CHANNEL,
} from '@faltu/modules/config';
import { createWebhookRoutes, enqueueWebhookDelivery, processWebhookDeliveries } from '@faltu/modules/webhooks';
import { createModerationRoutes } from '@faltu/modules/moderation';
import { conflict } from '@faltu/utils/error';
import { WS_BROADCAST_CHANNEL, userChannel } from '@faltu/utils/ws-channels';
import type { Request, Response, NextFunction } from 'express';
import { policyEnforcer } from './policy.js';
import { canManageOrderStore } from './dispatch-store-access.js';
import { attachCookieAuth, clearAuthCookies, csrfGuard, readCookie, REFRESH_COOKIE, requireCookieAuth, setAuthCookies, SESSION_COOKIE } from './cookies.js';

function maskPhone(phone: string): string {
  if (!phone) return phone;
  const cleaned = phone.replace(/^\+/, '');
  if (cleaned.length <= 4) return phone;
  return '+' + cleaned.slice(0, 2) + '****' + cleaned.slice(-2);
}

const env = getEnv();
const isProd = env.NODE_ENV === 'production';

const app = express();
// ponytail: one-hop trust for real client IP behind Caddy; required for rate-limit fairness
// Trust XFF only when explicitly configured behind a verified reverse proxy
// (audit M2 — `trust proxy 1` on a direct-facing app lets clients spoof XFF
// and bypass per-IP rate limits).
if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

// Assigned below once the provider adapter and Redis session cleanup helpers are initialized.
let revokeAllMaskedContactSessions: (orderId: string) => Promise<void> = async () => undefined;

/**
 * Shared idempotency KV (house convention: optional `Idempotency-Key` header,
 * Redis 24h). Order-create, payment checkout and inventory stock mutations all
 * replay-safe through this one client.
 */
const idempotencyKv = {
  get: (key: string) => redis.get(key),
  set: (key: string, value: string, ttlSec: number) =>
    redis.set(key, value, 'EX', ttlSec).then(() => undefined),
  setNx: async (key: string, value: string, ttlSec: number) =>
    (await redis.set(key, value, 'EX', ttlSec, 'NX')) === 'OK',
  del: (key: string) => redis.del(key).then(() => undefined),
  // Reuse the existing OTP/session lock-ownership pattern. A failed request
  // cannot delete another buyer's quote marker or a newer retry's lock.
  compareAndDelete: async (key: string, expectedValue: string): Promise<boolean> =>
    Number(await redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      1,
      key,
      expectedValue,
    )) === 1,
};
// Lazy store: pick Redis when it is ready, otherwise per-process memory.
// Built lazily so a slow Redis at boot does not permanently downgrade limits.
function lazyRateLimitStore() {
  let mem: MemoryStore | undefined;
  let redisStore: RedisStore | undefined;
  let redisStoreReady: Promise<void> | undefined;
  // express-rate-limit only calls init() on this outer adapter — hand the
  // real RedisStore its windowMs when it is built (rate-limit-redis v6+).
  let windowMs = 60_000;
  const pick = () => {
    if (redis.status === 'ready') {
      if (!redisStore) {
        redisStore = new RedisStore({
          sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<number | string>,
        });
        redisStoreReady = redisStore.init({ windowMs } as unknown as Parameters<RedisStore['init']>[0]);
      }
      return redisStore;
    }
    if (!mem) mem = new MemoryStore();
    return mem;
  };
  const store = {
    init: (options: { windowMs?: number }) => {
      if (options.windowMs) windowMs = options.windowMs;
    },
    increment: async (key: string) => {
      const s = pick();
      if (redisStoreReady) await redisStoreReady;
      return s.increment(key);
    },
    decrement: (key: string) => pick().decrement(key),
    resetKey: (key: string) => pick().resetKey(key),
  };
  return store as Store;
}
// Event bus (roadmap 126): Kafka mirror for ws:broadcast events when
// KAFKA_BROKER is set (Redpanda in dev compose). Best-effort — Redis
// pub/sub stays the source of truth for the WS gateway.
const busProducer = env.KAFKA_BROKER ? createBusProducer([env.KAFKA_BROKER], 'faltu-monolith') : null;
async function bcast(channel: string, event: string, data: unknown): Promise<void> {
  await redis.publish(WS_BROADCAST_CHANNEL, JSON.stringify({ channel, event, data }));
  if (busProducer) {
    await busProducer.publish(BUS_TOPIC, { channel, event, data });
  }
}
// ponytail: shared helper — was duplicated as getAvailableByProduct + getAvailableForCart
async function storeAvailableMap(storeId: string, productIds: string[]): Promise<Record<string, number>> {
  const levels = await listStoreLevels(storeId);
  const byId = new Map(levels.map((l) => [l.productId, l.available]));
  const out: Record<string, number> = {};
  for (const id of productIds) out[id] = byId.get(id) ?? 0;
  return out;
}
// Redpanda integration (roadmap Phase 3): domain-event sink handed to modules
// (location.ping, notification.created, fraud.verdict). Undefined without a
// broker → modules stay silent; Redis/Postgres stay authoritative either way.
const busEvents = busProducer ? createBusEmitter(busProducer) : undefined;
// Analytics events leg (ANALYTICS_INSTRUMENTATION.md): `domain:action`
// telemetry on its own topic, decoupled from ws mirror + domain events.
const analyticsBus = busProducer ? createAnalyticsEmitter(busProducer) : undefined;
/** Best-effort analytics emission — never breaks the order hot path. */
function analyticsEvent(name: string, data: unknown): void {
  analyticsBus?.emit(name, data).catch((err: unknown) => {
    logger.error({ err }, `[analytics] ${name} failed`);
  });
}
/** ponytail: one shared gateway, all LLM features share the budget map. */
const llmGateway = new AiGateway({
  providers: [new OllamaProvider('ollama')],
  budgetPaisa: {
    'fraud-advisory': 5_000,
    'subst-rerank': 2_000,
    'cx-reply': 3_000,
    'reply-suggestions': 3_000,
    'assistant': 3_000,
    'search': 2_000,
    'voice': 2_000,
  },
  onCall: recordAiCall,
});
// Bus monitor (roadmap Phase 3): own consumer group on faltu.events so every
// produced event is observable in the monolith log without touching ws fanout.
if (env.KAFKA_BROKER) {
  createBusConsumer([env.KAFKA_BROKER], 'faltu-monolith-monitor', BUS_TOPIC, (value) => {
    if (value && typeof value === 'object' && 'event' in value) {
      const msg = value as { event: string; data?: unknown };
      logger.info({ event: msg.event, data: msg.data }, 'bus event');
    }
  });
  createBusConsumer([env.KAFKA_BROKER], 'faltu-analytics-monitor', ANALYTICS_TOPIC, (value) => {
    if (value && typeof value === 'object' && 'event' in value) {
      const msg = value as { event: string; data?: unknown };
      logger.info({ event: msg.event, data: msg.data }, 'analytics event');
    }
  });
  // Map-match daemon (DELIVERY_MATCHING.md): consume location.ping fixes into
  // per-rider windows; match at 4 fixes and publish location.matched back.
  createBusConsumer([env.KAFKA_BROKER], 'faltu-map-match', BUS_TOPIC, (value) => {
    if (value && typeof value === 'object' && 'event' in value) {
      const msg = value as { event: string; data?: { riderId?: string; lat?: number; lng?: number; accuracy?: number; updatedAt?: string } };
      if (msg.event !== 'location.ping' || !msg.data?.riderId) return;
      const fix = {
        riderId: msg.data.riderId,
        lat: msg.data.lat as number,
        lng: msg.data.lng as number,
        accuracy: msg.data.accuracy,
        time: Math.floor(Date.parse(msg.data.updatedAt ?? new Date().toISOString()) / 1000),
        updatedAt: msg.data.updatedAt,
      };
      mapMatchWindow
        .push(fix)
        .then(async () => {
          if (!(await mapMatchWindow.isReady(fix.riderId))) return;
          const points = await mapMatchWindow.drain(fix.riderId);
          // guard: concurrent pings can double-pass isReady; the second drain
          // comes back empty — skip rather than fire an empty trace_route
          if (points.length < WINDOW_MIN_FIXES) return;
          const res = await mapMatchService.matchTrack(fix.riderId, points);
          if (res.matched) {
            await busEvents?.emit('location.matched', {
              riderId: res.riderId,
              trackId: res.trackId,
              distanceKm: res.distanceKm,
              durationMin: res.durationMin,
              pointsMatched: res.pointsMatched,
            });
            logger.info({ trackId: res.trackId, riderId: res.riderId, distanceKm: res.distanceKm }, 'location.matched');
          }
        })
        .catch((err: unknown) => {
          // daemon is best-effort — never crash the consumer
          logger.error({ err }, '[map-match] window/match failed');
        });
    }
  });
}
// Cross-process flag invalidation (FEATURE_FLAGS.md): any process's admin write
// drops the 60s DB-row flag cache here. Loopback in the current single-process
// deployment; protects future replicas/consumers.
{
  const redisSub = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  redisSub.on('message', () => {
    resetFlagCache();
  });
  redisSub.subscribe(FLAG_INVALIDATE_CHANNEL).catch((err: unknown) => {
    logger.error({ err }, 'flag invalidation subscribe failed');
  });
  // ponytail: subscriber connection only ever subscribes; never put commands on it
}
// Shared Redis KV — ponytail: 1 adapter covers get/set(ttl?)/del
const redisKv = {
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttlSec?: number) => {
    if (ttlSec) await redis.set(k, v, 'EX', ttlSec);
    else await redis.set(k, v);
  },
  del: async (k: string) => {
    await redis.del(k);
  },
  compareAndDelete: async (k: string, expectedValue: string) => {
    const deleted = await redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      1,
      k,
      expectedValue,
    );
    return Number(deleted) === 1;
  },
};

// Map-match daemon (DELIVERY_MATCHING.md): Valhalla /trace_route seam, fail-open
// without VALHALLA_URL (matches nothing, stores nothing). KV windows per rider.
const mapMatchService = new MapMatchService({
  kv: redisKv,
  viaValhalla: process.env['VALHALLA_URL']
    ? async (payload) => {
        const res = await fetch(`${String(process.env['VALHALLA_URL']).replace(/\/$/, '')}/trace_route`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = (await res.json()) as { error_code?: number; status_code?: number };
        if (!res.ok || body.status_code === 400) {
          // no tiles / no edges near location — fail open like the ETA provider
          throw new Error(`trace_route rejected (${body.error_code ?? res.status})`);
        }
        return body;
      }
    : undefined,
});
// 10-min idle expiry: a rider stalling under 4 fixes cannot leak a window key.
const mapMatchWindow = new MatchWindow(redisKv, { windowTtlSec: 600 });
const imageService = new ImageService(redisKv, { baseUrl: process.env['CDN_URL'] ?? 'https://cdn.faltu.app' });
const imageStorage = diskImageStorage(process.env['UPLOAD_DIR'] ?? './uploads');

/**
 * Legacy proof photos predate StoredImageRecord.private. Their productId is
 * the order id, unlike public catalog images (product id). Also check existing
 * DeliveryProof references so older evidence remains private after migration.
 * Cache by image id to avoid a database lookup on each public CDN request.
 */
async function isLegacyPrivateProofImage(id: string, productId: string | null): Promise<boolean> {
  const cacheKey = `faltu:img:legacy-proof-private:${id}`;
  const cached = await redis.get(cacheKey);
  if (cached === '1') return true;
  if (cached === '0') return false;

  const owningOrder = productId
    ? await prisma.order.findUnique({ where: { id: productId }, select: { id: true } })
    : null;
  const associatedProof = owningOrder
    ? null
    : await prisma.deliveryProof.findFirst({
        where: { photoUrl: `/images/${id}` },
        select: { orderId: true },
      });
  const isPrivate = Boolean(owningOrder || associatedProof);
  await redis.set(cacheKey, isPrivate ? '1' : '0', 'EX', isPrivate ? 86400 : 3600);
  return isPrivate;
}

/** WebP encoder (sharp, max 1024px, quality 80) — lazy import so sharp absence never breaks boot. */
let webpEncoderPromise: Promise<ImageEncoder | undefined> | undefined;
function loadWebpEncoder(): Promise<ImageEncoder | undefined> {
  webpEncoderPromise ??= (async () => {
    try {
      const sharp = (await import('sharp')).default;
      return (bytes: Buffer | Uint8Array) =>
        sharp(bytes)
          .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer();
    } catch {
      return undefined; // sharp unavailable → passthrough (stored as-is)
    }
  })();
  return webpEncoderPromise;
}
/**
 * City timezone resolve shared by kitchen hours + surge anchoring (multi-city
 * config): the city's zone on success; caller's fallback + warn log on failure.
 */
const cityTimeZoneOr = async <T extends null | undefined>(
  slug: string,
  fallback: T,
  warnMsg: string,
): Promise<string | T> => {
  try {
    return (await getCity(slug)).timezone;
  } catch (err) {
    logger.warn({ err, city: slug }, warnMsg);
    return fallback;
  }
};

/** Resolve OpenAPI artifacts from monorepo, package cwd, or Docker image layout. */
function resolveOpenApiFile(name: 'openapi.json' | 'openapi.yml'): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env['OPENAPI_SPEC_DIR'] ? join(process.env['OPENAPI_SPEC_DIR'], name) : null,
    join(process.cwd(), 'docs', name),
    join(process.cwd(), '../../docs', name),
    join(process.cwd(), name),
    join(here, '../../../docs', name),
    join(here, '../../../../docs', name),
  ].filter((p): p is string => Boolean(p));

  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return null;
}

const corsOrigins = getCorsOrigins(env);
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      // allow non-browser / same-origin tools (no Origin header)
      if (!origin || corsOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'],
    // ADR-024: buyer-web cookie mode needs credentials on cross-origin (same-site) fetch
    credentials: true,
  }),
);
app.use(compression());
// This narrow parser runs BEFORE the generic 7 MB JSON parser so a YouPI
// callback cannot force a multi-megabyte parse or allocation. The exact raw
// bytes are retained for HMAC verification; other application JSON traffic
// retains its existing payload limit.
app.use(
  '/payments/youpi/webhook',
  express.json({
    limit: '16kb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
// Generic JSON parser (image uploads may contain 5 MB base64 binaries).
app.use(
  express.json({
    limit: '7mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);

app.use((req: Request, res: Response, next: NextFunction) => {
  // X-Correlation-ID is the canonical trace header (architecture doc §3.4/§19.1);
  // X-Request-Id kept as a legacy alias — accept either, echo both downstream.
  // Accept only bounded, single-line trace IDs; never echo or log arbitrary
  // client-supplied header values such as URLs, tokens, or control characters.
  const id = resolveCorrelationId(req.headers);
  req.headers['x-correlation-id'] = id;
  req.headers['x-request-id'] = id;
  res.setHeader('X-Correlation-ID', id);
  next();
});

// Header API versioning (API_VERSIONING.md): Accept-Version negotiation,
// Faltu-Version* response headers, 410 for sunset versions.
app.use(apiVersionMiddleware());

/** TTL counter KV for fraud velocity windows (Redis). */
const velocityKv: VelocityKv = redisKv;

/** Tier-2 device window: recent order fingerprints per device (24h, best-effort). */
const FRAUD_EVENT_WINDOW_SEC = 86_400;
const FRAUD_EVENT_WINDOW_MAX = 100;

/**
 * Card velocity window (FRAUD_DETECTION.md VelocityCounter): uses per card
 * fingerprint, 10-min sliding. Breach (>3 in window) escalates the order's
 * FraudScore to REVIEW — the doc's "Manual review" action.
 */
const CARD_WINDOW_SEC = 600;
const CARD_WINDOW_MAX_USES = 50;

async function recordCardUse(fp: string, orderId: string): Promise<void> {
  try {
    const kv = velocityKv;
    const key = `faltu:fraud:cards:${fp}`;
    await pushWindowItem(kv, key, new Date().toISOString(), {
      ttlSec: CARD_WINDOW_SEC,
      cap: CARD_WINDOW_MAX_USES,
    });
    // ponytail: window write is still non-atomic GET+SET — concurrent writers
    // can lose updates; fine for advisory windows, Redis Lua if that ever matters
    const cutoff = Date.now() - CARD_WINDOW_SEC * 1000;
    const recent = await windowItemsSince<string>(kv, key, cutoff);
    const score = cardVelocityScore(
      recent.map((at) => ({ at })),
      { now: new Date().toISOString(), windowMin: CARD_WINDOW_SEC / 60, maxOrders: 3 },
    );
    if (score === 1) {
      // Token rotation defeats this check — client-supplied tokens are the
      // identity proxy; stable network tokens arrive with a real PSP.
      logger.warn({ fingerprint: fp.slice(0, 8), orderId, usesInWindow: recent.length }, 'CARD_VELOCITY breach — escalating to manual review');
      const row = await prisma.fraudScore.findUnique({ where: { orderId } });
      if (!row || row.decision === 'BLOCK') return; // never touch a block
      const rules = Array.isArray(row.triggeredRules)
        ? (row.triggeredRules as string[])
        : [];
      if (!rules.includes('card_velocity')) rules.push('card_velocity');
      await prisma.fraudScore.updateMany({
        // decision guard closes the BLOCK-clobber race (concurrent tier-1
        // escalation between our read and write); 0.4 = REVIEW band entry
        // per fraudDecision (<0.4 ALLOW, 0.4–0.7 REVIEW).
        where: { orderId, decision: { not: 'BLOCK' } },
        data: {
          decision: 'REVIEW',
          triggeredRules: rules,
          finalScore: Math.max(row.finalScore, 0.4),
        },
      });
    }
  } catch (err) {
    // velocity is advisory — a Redis/DB hiccup must not fail checkout
    logger.warn({ err }, 'recordCardUse failed');
  }
}

async function deviceEventsFor(
  redis: Redis,
  o: { deviceId?: string; deliveryAddress?: string },
): Promise<DeviceEvent[]> {
  if (!o.deviceId) return [];
  try {
    const kv = velocityKv;
    const key = `faltu:fraud:events:${o.deviceId}`;
    await pushWindowItem(
      kv,
      key,
      { deviceId: o.deviceId, address: o.deliveryAddress, at: new Date().toISOString() },
      { ttlSec: FRAUD_EVENT_WINDOW_SEC, cap: FRAUD_EVENT_WINDOW_MAX },
    );
    return await windowItems<DeviceEvent>(kv, key);
  } catch {
    return [];
  }
}

/**
 * Tier-3 fraud advisory (FRAUD_DETECTION.md) — local Ollama when LLM_ENABLED=1,
 * else undefined (rules-only scoring). Output is logged, never used in the decision.
 */
const fraudLlmReasoner: ((ctx: Tier3Context) => Promise<LlmAdvisoryOutput | null>) | undefined =
  env.LLM_ENABLED === '1'
    ? async (ctx) => {
        const res = await llmGateway.generate({
          feature: 'fraud-advisory',
          messages: buildTier3Prompt(ctx),
        });
        return parseLlmAdvisory(res.text);
      }
    : undefined;

app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    // Only the matched Express route template is safe for metrics and logs.
    // req.originalUrl may contain coordinates, addresses, tokens and free text.
    const route = requestLogRoute(req);
    const labels = { route, method: req.method, status: String(res.statusCode) };
    incCounter('http_requests_total', labels);
    recordHttpRequest(route, res.statusCode);
    observeDuration('http_request_duration_seconds', { route, method: req.method }, durationMs / 1000);
    logger.info({
      method: req.method,
      route,
      status: res.statusCode,
      duration: durationMs,
      requestId: req.headers['x-request-id'],
    });
  });
  next();
});

/**
 * Dedicated metrics credential: env value, or a protected file (Docker-style
 * secret). Never a repo value. Read once at boot.
 */
const METRICS_TOKEN: string | undefined = readMetricsToken();

/** Label value for the substitution-window gauges (the window they cover). */
const SUBSTITUTION_WINDOW_LABEL =
  SUBSTITUTION_WINDOW_MS % 3_600_000 === 0
    ? `${SUBSTITUTION_WINDOW_MS / 3_600_000}h`
    : `${Math.round(SUBSTITUTION_WINDOW_MS / 60_000)}m`;

/**
 * Prometheus (v3) cannot send custom headers, so a scrape presents the
 * dedicated metrics credential as `Authorization: Bearer <token>`. The global
 * opaque-session middleware would reject that non-session bearer with 401 before
 * any route runs, so the credential is moved to x-metrics-token here. Only the
 * exact metrics credential is affected — user bearer credentials still go
 * through normal opaque-session resolution.
 */
app.use(metricsAuthMiddleware(METRICS_TOKEN));

/**
 * One indexed user read per authenticated request, plus a Staff or Store
 * read for store-scoped and partner calls. Logout is exempt so a disabled
 * session can still be revoked. Trade-off: staff deactivation is immediate;
 * buyer/admin requests pay one primary-key lookup.
 */
async function accountStatusGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method === 'POST' && req.path === '/auth/logout') {
    next();
    return;
  }
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  if (!user?.sub) {
    next();
    return;
  }
  const row = await prisma.user.findUnique({
    where: { id: user.sub },
    select: { deletedAt: true, role: true },
  });
  let staffActive = false;
  if (STORE_SCOPED_ROLES.has(user.role) && user.storeId) {
    const hit = await prisma.staff.findFirst({
      where: { userId: user.sub, role: user.role, storeId: user.storeId, active: true },
      select: { id: true },
    });
    staffActive = Boolean(hit);
  }
  let partnerOwnsStore = false;
  if (user.role === 'partner' && user.storeId) {
    const store = await prisma.store.findFirst({
      where: { id: user.storeId, partnerId: user.sub },
      select: { id: true },
    });
    partnerOwnsStore = Boolean(store);
  }
  const verdict = accountVerdict(user, row, staffActive, partnerOwnsStore);
  if (verdict === 'revoked') {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Session revoked' } });
    return;
  }
  if (verdict === 'role-mismatch') {
    // A role change invalidates the old privilege context. Revoke this login
    // family so a refresh cannot silently re-issue a session with new rights.
    if (user.jti) await revokeSessionFamily(redisKv, user.jti);
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Account permissions changed; sign in again' },
    });
    return;
  }
  if (verdict === 'disabled') {
    res.status(403).json({ error: { code: 'ACCOUNT_DISABLED', message: 'This account is disabled' } });
    return;
  }
  next();
}

// Register authentication before route handlers. Express executes middleware
// in registration order; mounting this below the order routes leaves those
// handlers without req.user and makes every protected request look anonymous.
// redisKv is the same Redis-backed session adapter used by otpKv below.
app.use(expressAuth(redisKv as unknown as SessionKv));
app.use(attachCookieAuth(redisKv as unknown as SessionKv));
app.use(revocationGuard(redisKv as unknown as Parameters<typeof revocationGuard>[0]));
app.use(accountStatusGuard);
app.use(csrfGuard);

const limiter = rateLimit({
  windowMs: 60_000,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userIdKey,
  store: lazyRateLimitStore(),
  validate: false,
});

app.use(limiter);

// Per-endpoint rate limiters (RATE_LIMITING.md target design)
// Scale with global RATE_LIMIT_MAX so tests with high limits don't hit per-endpoint limits.
const isTestMode = env.RATE_LIMIT_MAX > 5000;
const scale = isTestMode ? 1000 : 1;

function makeLimiter(max: number, windowMs = 60_000, keyGenerator?: (req: Request) => string) {
  return rateLimit({
    windowMs,
    max: max * scale,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyGenerator ?? ((req) => ipKeyGenerator(req.ip ?? 'unknown')),
    store: lazyRateLimitStore(),
    validate: false,
    handler: (req, res) => {
      const retryAfter = Math.ceil(windowMs / 1000);
      res.set('Retry-After', String(retryAfter));
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests', details: { retryAfterSec: retryAfter } },
      });
    },
  });
}

// Key generators (pure — unit-tested in rate-limit-keys.test.ts)
import { ipKey, userIdKey, riderIdKey, adminKey } from './rate-limit-keys.js';
import { metricsAuthMiddleware, readMetricsToken, tokenMatches } from './metrics-auth.js';
import { operationalFailureCounter } from './failure-counters.js';

// Rate limiters per endpoint group (RATE_LIMITING.md target)
const authLimiter = makeLimiter(10, 60_000, ipKey);              // 10 req/min per IP
const ordersPostLimiter = makeLimiter(30, 60_000, userIdKey);     // 30 req/min per user
const cartLimiter = makeLimiter(100, 60_000, userIdKey);          // 100 req/min per user
const locationIngestLimiter = makeLimiter(60, 60_000, riderIdKey); // 60 req/min per rider
const adminLimiter = makeLimiter(30, 60_000, adminKey);           // 30 req/min per admin
const webhookLimiter = makeLimiter(100, 60_000, () => 'webhook'); // 100 req/min across all webhook providers (static key — the x-webhook-provider header is client-spoofable; audit H2)
const publicLimiter = makeLimiter(60, 60_000, ipKey);             // 60 req/min per IP
const catalogLimiter = makeLimiter(200, 60_000, userIdKey);       // 200 req/min per user
const aiLimiter = makeLimiter(30, 60_000, userIdKey);             // 30 req/min per user (LLM burn)

// Single stuck-status source: the /metrics gauge and the ops-dashboard SLA
// breach list must never disagree about the same order.
const STUCK_ORDER_STATUSES = SLA_STUCK_STATUSES;
const STUCK_ORDER_MS = 45 * 60 * 1000;
// Return requests awaiting ops action (PENDING) older than 2h.

app.get('/metrics', (req: Request, res: Response, next: NextFunction) => {
  if (METRICS_TOKEN) {
    // The scrape's bearer credential is normalised to this header by the
    // middleware above (Prometheus cannot set custom headers).
    const header = req.headers['x-metrics-token'];
    if (tokenMatches(typeof header === 'string' ? header : undefined, METRICS_TOKEN)) return next();
  }
  requireAuth(req, res, () => requireRole('admin')(req, res, next));
}, async (_req: Request, res: Response) => {
  try {
    // Scrape-time gauges: orders stuck in an active status for > 45 min.
    const stuck = await prisma.order.groupBy({
      by: ['status'],
      where: { status: { in: [...STUCK_ORDER_STATUSES] }, updatedAt: { lt: new Date(Date.now() - STUCK_ORDER_MS) } },
      _count: true,
    });
    for (const s of stuck) {
      const n = s._count as unknown as { _all?: number } | number | undefined;
      const value = typeof n === 'number' ? n : n?._all ?? 0;
      setGauge('orders_stuck_total', { status: String(s.status) }, value);
    }
  } catch {
    // metrics still serve; gauges just absent this pull
  }
  // Returns backlog: PENDING return requests awaiting ops past the ageing
  // window (authoritative source: the returns module).
  try {
    setGauge('returns_stuck_total', {}, await countStuckReturns());
  } catch {
    /* gauge absent this pull */
  }
  // Substitution-rate pair (authoritative source: the order module) — grocery
  // orders created in the window vs those that ended up with a swapped line.
  try {
    const sub = await countGrocerySubstitutionWindow();
    setGauge('grocery_orders_created', { window: SUBSTITUTION_WINDOW_LABEL }, sub.created);
    setGauge('grocery_orders_substituted', { window: SUBSTITUTION_WINDOW_LABEL }, sub.substituted);
  } catch {
    /* gauges absent this pull */
  }
  // Database availability at scrape time (1 = reachable).
  setGauge('db_up', {}, (await prisma.$queryRaw`SELECT 1`.then(() => 1).catch(() => 0)) as number);
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.send(renderMetrics());
});

// AI spend visibility (IMPLEMENTATION_STAGES.md D2) — per-feature cost rows
// from the live onCall hook; in-memory, resets on restart.
app.get(
  '/ai/costs',
  adminLimiter,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({ costs: aiCostSnapshot() });
  }),
);

/** Dependency gate shared by /health and /readyz (architecture §12.3). */
async function dependencyChecks(): Promise<{ checks: Record<string, string>; healthy: boolean }> {
  const checks: Record<string, string> = {};
  let healthy = true;

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks['database'] = 'ok';
  } catch {
    checks['database'] = 'error';
    healthy = false;
  }

  try {
    await redis.ping();
    checks['redis'] = 'ok';
  } catch {
    checks['redis'] = 'error';
    healthy = false;
  }

  return { checks, healthy };
}

// K8s-style probes (architecture §12.3): liveness = process alive (no dependency
// check); readiness = same dependency gate as /health; /health stays the
// aggregate used by the ws-gateway smoke + demo e2e.
app.get('/healthz', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.get('/readyz', async (_req: Request, res: Response) => {
  const { checks, healthy } = await dependencyChecks();
  if (!healthy) {
    res.status(503).json({ status: 'degraded', checks });
    return;
  }
  res.json({ status: 'ok', checks });
});

app.get('/health', async (_req: Request, res: Response) => {
  const { checks, healthy } = await dependencyChecks();
  checks['uptime'] = String(process.uptime());

  if (!healthy) {
    res.status(503).json({ status: 'degraded', checks });
    return;
  }
  res.json({ status: 'ok', checks });
});

app.get('/openapi.json', (_req: Request, res: Response) => {
  const path = resolveOpenApiFile('openapi.json');
  if (!path) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'OpenAPI JSON not found' } });
    return;
  }
  res.type('application/json').send(readFileSync(path, 'utf8'));
});

app.get('/openapi.yaml', (_req: Request, res: Response) => {
  const path = resolveOpenApiFile('openapi.yml');
  if (!path) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'OpenAPI YAML not found' } });
    return;
  }
  res.type('application/yaml').send(readFileSync(path, 'utf8'));
});

// ponytail: placeholder SVGs for products without uploaded images — uuid ids
// fall through to imageRoutes (registered below) which serves stored bytes.
import { placeholderSvg, placeholderEtag } from './placeholder-image.js';

app.get(
  '/images/:productId',
  asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const productId = String(req.params.productId ?? '');
    if (IMAGE_UUID_RE.test(productId)) {
      next();
      return;
    }
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, category: true, imageUrl: true },
    });
    if (!product || !product.imageUrl) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Product image not found' } });
      return;
    }
    const name = product.name.slice(0, 40);
    const svg = placeholderSvg(product.name, product.category);
    const etag = placeholderEtag(product.id, product.name, product.category);
    res.setHeader('ETag', etag);
    // CDN-ready: max-age 1 day; ETag changes when name/category change.
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (String(req.headers['if-none-match'] ?? '') === etag) {
      res.status(304).end();
      return;
    }
    res.type('image/svg+xml').send(svg);
  }),
);

// Uploaded-image serving (spine: catalog cards + buyer-web render product
// images). uuid ids fall through from the placeholder route above; missing
// files fall back to the deterministic placeholder instead of 404.
// helmet() defaults these to CORP: same-origin, which breaks cross-origin
// <img> loads from the Vite dev ports — images are public cacheable assets.
app.use(
  '/images',
  (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  },
  imageRoutes({
    service: imageService,
    storage: imageStorage,
    baseUrl: process.env['CDN_URL'] ?? 'https://cdn.faltu.app',
    encoder: loadWebpEncoder(),
    isLegacyPrivateProof: isLegacyPrivateProofImage,
    placeholder: async (productId) => {
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, category: true },
      });
      if (product) {
        return {
          svg: placeholderSvg(product.name, product.category),
          etag: placeholderEtag(product.id, product.name, product.category),
        };
      }
      // Restaurant cover (`Store.imageUrl = /images/{storeId}`) — same
      // deterministic SVG, cuisine stands in as the colour category.
      const store = await prisma.store.findUnique({
        where: { id: productId },
        select: { id: true, name: true, cuisine: true },
      });
      if (!store) return undefined;
      return {
        svg: placeholderSvg(store.name, store.cuisine),
        etag: placeholderEtag(store.id, store.name, store.cuisine),
      };
    },
  }),
);

/** Shared Redis for city config + feature flags (`faltu:city:*`, `faltu:flags`). */
const configKv = redisKv;

/** ponytail: stateless KV adapters — one singleton each, not per-call factories. */
const redisGeoKv = {
  hgetall: (k: string) => redis.hgetall(k),
  hset: async (k: string, f: string, v: string) => { await redis.hset(k, f, v); },
  hdel: async (k: string, f: string) => { await redis.hdel(k, f); },
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttl: number) => { await redis.set(k, v, 'EX', ttl); },
  expire: async (k: string, ttl: number) => { await redis.expire(k, ttl); },
};
const redisTtlKv = redisKv;

/** Store coverage GeoHash index KV (SERVICEABILITY.md) — Redis HASH buckets. */
const storeGeoKv = redisGeoKv;

/** Store lat/lng for dispatch/surge seams — fail-open to null on geo lookup errors. */
const dispatchStoreLocation = async (storeId: string) => {
  try {
    const g = await storeGeoOf(storeId, { prisma });
    return g ? { lat: g.lat, lng: g.lng } : null;
  } catch {
    return null;
  }
};

/** Stage 17 lite: order ratings (`faltu:order:rating:{orderId}`). Stage 37: del. */
const ratingKv = redisKv;

/** Stage 5 lite — kill switches via GET /config/flags overlay. */
const isFeatureEnabled = (key: string) => isFlagEnabled(key, { kv: configKv, prisma });

const pairStatsKv = {
  // faltu:subst:{from} → hash {to: JSON {offered, accepted}}
  getPairStats: async (fromProductId: string) => {
    try {
      const raw = await redis.hgetall(`faltu:subst:${fromProductId}`);
      const out: Record<string, { offered: number; accepted: number }> = {};
      for (const [to, v] of Object.entries(raw)) {
        try {
          out[to] = JSON.parse(v) as { offered: number; accepted: number };
        } catch {
          // skip corrupt entry
        }
      }
      return out;
    } catch {
      return {};
    }
  },
  bump: async (fromProductId: string, toProductId: string, stat: 'offered' | 'accepted') => {
    try {
      const key = `faltu:subst:${fromProductId}`;
      const raw = await redis.hget(key, toProductId);
      const cur: { offered: number; accepted: number } = raw
        ? (JSON.parse(raw) as { offered: number; accepted: number })
        : { offered: 0, accepted: 0 };
      cur[stat] += 1;
      await redis.hset(key, toProductId, JSON.stringify(cur));
      await redis.expire(key, 60 * 60 * 24 * 90); // 90-day cohort window
    } catch {
      // learning is best-effort
    }
  },
};

// Smart routing: configure BOTH Expo and FCM when their credentials are available,
// and route each device token to its compatible sender (Expo tokens -> Expo,
// FCM tokens -> FCM). Global selection would misroute a valid token when both
// types are stored. Falls back to console for push when neither is configured.
const channelProviders = createSmartChannelProviders(process.env, {
  getDeviceToken: async (userId: string) => {
    const row = await deviceTokenOf(userId);
    return row?.token ?? process.env['PUSH_DEVICE_TOKEN'] ?? null;
  },
  onTokenInvalid: async (userId, token) => {
    await deleteDeviceTokenOf(userId, token);
  },
});
// Self-check log for push provider (mirrors the PSP self-check).
const expoConfigured = !!process.env['EXPO_ACCESS_TOKEN'] || process.env['EXPO_PUSH_ENABLED'] === '1';
const fcmConfigured = !!process.env['FCM_SERVICE_ACCOUNT'];
if (!expoConfigured && !fcmConfigured) {
  logger.warn('Push provider is console-only — set EXPO_ACCESS_TOKEN or FCM_SERVICE_ACCOUNT for real delivery');
} else {
  logger.info({ expo: expoConfigured, fcm: fcmConfigured }, 'Push provider initialized');
}

/** NOTIFICATIONS.md §4: per-user channel toggles + quiet hours. */
async function providersFor(userId: string) {
  const prefs = await getPreference(userId);
  return filterChannelsFor(channelProviders, prefs);
}

// Shared fan-out composite (durable inbox → channels → ws mirrors) for the
// three record→deliver→bcast call sites below.
const notifier = createNotifier({
  broadcast: bcast,
  resolveProviders: providersFor,
  setNx: async (k, v, ttl) => (await redis.set(k, v, 'EX', ttl, 'NX')) === 'OK',
  busEvents,
  observeDuration,
});

/**
 * Fulfilment fork (ETERNAL_SPLIT): `Store.cuisine` set = restaurant (Mode F,
 * Zomato shape) — the partner owns its own food and has no StockSlot rows, so
 * every stock hook is a no-op. `cuisine` null = dark store / kirana (Mode Q,
 * Blinkit shape) — inventory is platform-owned and SOFT→HARD reserved.
 */
async function isMenuStore(storeId: string): Promise<boolean> {
  // ponytail: one extra read per stock call; add a TTL cache if profiling shows it on the hot path.
  const row = await prisma.store.findUnique({ where: { id: storeId }, select: { cuisine: true } });
  return Boolean(row?.cuisine);
}

/** Mode Q reserve: promote the cart's own SOFT hold, else reserve fresh AVAILABLE. */
async function reserveStoreLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  return reserveWithFallback(promoteLines, reserveLines, reserveOrderLines, storeId, lines, holderKey, operationKey);
}

/**
 * Reserve attempt outcomes are operational signals: "not enough stock" and
 * hard failures are what an ops alert needs. Bounded reason label only.
 */
async function reserveStoreLinesInstrumented(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  try {
    const ok = await reserveStoreLines(storeId, lines, holderKey, operationKey);
    if (!ok) incCounter('inventory_reservation_failures_total', { reason: 'out_of_stock' });
    return ok;
  } catch (err) {
    incCounter('inventory_reservation_failures_total', { reason: 'error' });
    throw err;
  }
}

// Late-bound dispatch seam: the reaction closes over this before dispatchDeps
// exists. The monolith sets readyOffer.run after createDispatchRoutes is built.
const readyOffer: { run: ((orderId: string) => Promise<unknown>) | null } = { run: null };

const supportRefundGate: SupportRefundGate = {
  withRefundAuthorization: (payment, actorId, caseId, work) =>
    withSupportRefundCaseAuthorization(
      caseId,
      actorId,
      (supportCase) => assertSupportRefundCaseAllowed(payment, supportCase),
      work,
    ),
};

const orderStock: OrderServiceDeps = {
  swapOrderStockInTransaction: async (tx, storeId, fromProductId, toProductId, quantity, holderKey, operationKey) => {
    const store = await tx.store.findUnique({ where: { id: storeId }, select: { cuisine: true } });
    if (!store) throw new Error('Substitution store missing');
    // Restaurant menu stores have no grocery stock ledger.
    if (store.cuisine) return;
    await swapOrderStockInTransaction(tx, storeId, fromProductId, toProductId, quantity, holderKey, operationKey);
  },
  reserveLines: whenStocked(isMenuStore, reserveStoreLinesInstrumented),
  reserveCheckoutLines: async (storeId, lines, claim) => {
    if (await isMenuStore(storeId)) return true;
    try {
      const ok = await reserveCheckoutLines(storeId, lines, claim);
      if (!ok) incCounter('inventory_reservation_failures_total', { reason: 'out_of_stock' });
      return ok;
    } catch (err) {
      incCounter('inventory_reservation_failures_total', { reason: 'error' });
      throw err;
    }
  },
  releaseLines: whenStocked(isMenuStore, releaseLines),
  consumeLines: whenStocked(isMenuStore, consumeLines),
  restockLines: whenStocked(isMenuStore, restockLines),
  isMenuStore,
  /**
   * Merchant reject → IOOS: hide the menu items the kitchen cannot cook.
   * Scoped by storeId so a bad caller cannot unlist another store's products.
   */
  markProductsUnlisted: async (storeId, productIds) => {
    await prisma.product.updateMany({
      where: { id: { in: productIds }, storeId },
      data: { listed: false },
    });
  },
  isFeatureEnabled,
  ratingKv,
  pairStatsKv,
  /**
   * Substitution V2 rerank (LLM-Enhanced, roadmap 212): local Qwen3 via
   * Ollama when LLM_ENABLED=1 (dietary fit / meal context), else the
   * deterministic dietary rerank (veg-fit, price comfort band).
   */
  rerankCandidates:
    env.LLM_ENABLED === '1'
      ? async (ranked, orig) => {
          const res = await llmGateway.generate({
            feature: 'subst-rerank',
            messages: [
              {
                role: 'system',
                content:
                  'You rank substitute grocery products for a picker. Prefer dietary fit, meal context and brand quality. Reply with ONLY a JSON array of productIds in preference order, e.g. ["p2","p1"], or [] if none fit.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  original: orig.name,
                  pricePaisa: orig.pricePaisa,
                  candidates: ranked.map((c) => ({ id: c.productId, name: c.name, pricePaisa: c.pricePaisa })),
                }),
              },
            ],
          });
          const reordered = llmRankReorder(res.text, ranked);
          return reordered.length > 0 ? reordered : dietaryRerank(ranked, orig);
        }
      : async (ranked, orig) => dietaryRerank(ranked, orig),
  /** Tier-1 order fraud scoring (FRAUD_DETECTION.md) — audit row per order. */
  recordFraudScore: async (o) => {
    await evaluateOrderFraud({
      ...o,
      velocityKv: velocityKv,
      llmReasoner: fraudLlmReasoner,
      deviceEvents: await deviceEventsFor(redis, o),
      busEvents,
    });
  },
  /**
   * B.5 — Autonomous CX agent: local Ollama when LLM_ENABLED=1 refines the
   * rules-first canned reply, else rules stand.
   */
  cxLlm:
    env.LLM_ENABLED === '1'
      ? async (query: string, context: string) => {
          const res = await llmGateway.generate({
            feature: 'cx-reply',
            messages: [
              {
                role: 'system',
                content:
                  'You are a customer-experience agent. Answer the customer query using only the order context. Be concise and helpful; if the query is out of scope, suggest contacting support.',
              },
              {
                role: 'user',
                content: `Order context:\n${context}\n\nCustomer query: ${query}`,
              },
            ],
          });
          return res.text;
        }
      : undefined,
  // ponytail: D.1 vision seam stays undefined — OllamaProvider is text-only
  // (ChatMessage.content: string, providers.ts), no image-message support;
  // verdicts fall back to unverifiable until a multimodal provider lands.
  returnVision: undefined,
  /** Stage 13: SLA from city config for store (default city when store unmatched). */
  getSlaMinutes: async (storeId: string) => {
    try {
      const cities = await listCities({ kv: configKv });
      const outlet = await prisma.store.findUnique({
        where: { id: storeId },
        select: { citySlug: true },
      });
      // An explicit but missing city configuration must not inherit a
      // different legacy city's promise. Keep only a neutral fallback for
      // displaying an old timeline while the mapping is repaired.
      if (outlet?.citySlug != null) {
        return cities.find((city) => city.slug === outlet.citySlug)?.slaMinutes ?? 10;
      }
      const hit = cities.find((city) => city.defaultStoreId === storeId);
      if (hit) return hit.slaMinutes;
      const ggn = cities.find((city) => city.slug === 'gurgaon');
      return ggn?.slaMinutes ?? 10;
    } catch {
      return 10;
    }
  },
  onOrderTotalIncreased: async (orderId: string, totalPaisa: number) => {
    // The PSP is part of the decision: a captured real-PSP payment cannot be
    // raised (the delta needs a second charge) — the payment module refuses.
    const p = await syncAmountToOrderTotal(orderId, totalPaisa, {
      razorpay: razorpayProvider,
    });
    return p ? { amountPaisa: p.amountPaisa, status: p.status } : null;
  },
  /** Stage 9–11: refund ledger, then optionally settle order to SETTLED. */
  onReturnCompleted: async (orderId: string, actorId: string, refundAmountPaisa?: number) => {
    const pay = await getPaymentByOrderId(orderId);
    if (!pay) return null;
    if (pay.status !== 'CONFIRMED' && pay.status !== 'REFUNDED') return null;
    const updated = await markRefunded(pay.id, actorId, {
      // Order is already RETURNED — advanceToRefunded cannot cancel; payment still REFUNDED
      onRefunded: async (oid, aid) => {
        await advanceToRefunded(oid, aid, orderStock);
      },
    }, refundAmountPaisa);
    if (await isFeatureEnabled('auto_settle_on_refund')) {
      try {
        await advanceToSettled(orderId, actorId, orderStock);
      } catch {
        /* support can POST /orders/:id/settle */
      }
    }
    return {
      paymentId: updated.id,
      paymentStatus: updated.status,
      amountPaisa: updated.refundedAmountPaisa ?? updated.amountPaisa,
    };
  },
  /** Stage 10–11: cancel refund → REFUNDED order, then optionally SETTLED. */
  onOrderCancelled: async (
    orderId: string,
    actorId: string,
    authorization?: { actorRole: string; caseId?: string },
  ) => {
    const pay = await getPaymentByOrderId(orderId);
    if (!pay) return null;
    if (pay.status !== 'CONFIRMED' && pay.status !== 'REFUNDED') return null;

    try {
      const supportInitiated = authorization?.actorRole === 'support';
      const supportCaseId = supportInitiated ? authorization?.caseId : undefined;
      if (pay.status === 'CONFIRMED' && supportInitiated && !supportCaseId) {
        return {
          paymentId: pay.id,
          paymentStatus: 'REFUND_BLOCKED',
          amountPaisa: 0,
          ledgerStatus: null,
        };
      }

      const updated = await markRefunded(
        pay.id,
        actorId,
        {
          onRefunded: async (oid, aid) => {
            await advanceToRefunded(oid, aid, orderStock);
          },
          ...(supportCaseId ? { supportRefunds: supportRefundGate } : {}),
        },
        undefined,
        supportCaseId ? `Support cancellation case ${supportCaseId}` : undefined,
        supportCaseId,
      );

      if (await isFeatureEnabled('auto_settle_on_refund')) {
        try {
          await advanceToSettled(orderId, actorId, orderStock);
        } catch {
          /* support can POST /orders/:id/settle */
        }
      }
      return {
        paymentId: updated.id,
        paymentStatus: updated.status,
        amountPaisa: updated.refundedAmountPaisa ?? updated.amountPaisa,
        ledgerStatus: 'PROCESSED' as const,
      };
    } catch (err) {
      if (
        authorization?.actorRole === 'support' &&
        err instanceof AppError &&
        err.code === 'SUPPORT_REFUND_CASE_INVALID'
      ) {
        logger.warn(
          { orderId, paymentId: pay.id, actorId, err },
          'support cancel auto-refund blocked by locked refund-case policy',
        );
        return {
          paymentId: pay.id,
          paymentStatus: 'REFUND_BLOCKED',
          amountPaisa: 0,
          ledgerStatus: null,
        };
      }

      // markRefunded may have persisted a PENDING/FAILED ledger row before throwing.
      // Re-read it so the cancel response can report the authoritative refund outcome.
      let ledgerStatus: 'PENDING' | 'FAILED' | 'PROCESSED' | null = null;
      try {
        const latest = await prisma.refund.findFirst({
          where: { paymentId: pay.id },
          orderBy: { createdAt: 'desc' },
        });
        if (latest && (latest.status === 'PENDING' || latest.status === 'FAILED' || latest.status === 'PROCESSED')) {
          ledgerStatus = latest.status as 'PENDING' | 'FAILED' | 'PROCESSED';
        }
      } catch {
        // best-effort; leave ledgerStatus null (unknown)
      }
      const latestPayment = await getPaymentByOrderId(orderId).catch(() => null);
      logger.warn(
        {
          orderId,
          paymentId: pay.id,
          ledgerStatus,
          paymentStatus: latestPayment?.status ?? pay.status,
          outcome: ledgerStatus ? 'persisted' : 'unknown',
        },
        'order cancel refund did not complete',
      );
      return {
        paymentId: pay.id,
        paymentStatus: latestPayment?.status ?? pay.status,
        amountPaisa: latestPayment?.refundedAmountPaisa ?? latestPayment?.amountPaisa ?? pay.amountPaisa,
        ledgerStatus,
      };
    }
  },
  onSubstituted: async (order, swap) => {
    incCounter('orders_substituted_total', {});
    analyticsEvent('order:substituted', { orderId: order.id, fromProductId: swap.fromProductId, toProductId: swap.toProductId, deltaPaisa: swap.deltaPaisa });
    try {
      await notifier({
        userId: order.buyerId,
        type: 'ORDER_STATUS',
        title: 'Item substituted',
        body: `${swap.quantity}× item replaced (${swap.deltaPaisa >= 0 ? '+' : ''}${swap.deltaPaisa}p)`,
        data: { orderId: order.id, fromProductId: swap.fromProductId, toProductId: swap.toProductId },
        deliverData: { orderId: order.id },
        event: 'order.substituted',
        wsData: { orderId: order.id, fromProductId: swap.fromProductId, toProductId: swap.toProductId, deltaPaisa: swap.deltaPaisa },
        opsData: { orderId: order.id, storeId: order.storeId },
      });
    } catch {
      // substitution already committed — notification is best-effort
    }
  },
  onStatusChange: createOrderStatusReaction({
    onDeliveryEnded: (orderId) => revokeAllMaskedContactSessions(orderId),
    notifier,
    analytics: analyticsEvent,
    prisma,
    getRiderLocation: (riderId) => getRiderLocation(riderId, { locationKv: redisTtlKv }),
    getStoreState,
    accrueDelivery,
    enqueueWebhookDelivery: (wh, payload) => enqueueWebhookDelivery({ prisma }, wh, payload),
    incCounter,
    logger,
    offerOnReady: (orderId) => Promise.resolve(readyOffer.run?.(orderId) ?? null),
    isMenuStore,
  }),
};

const actor = (req: Request) => {
  const u = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  return u ? { role: u.role, sub: u.sub } : null;
};
const ALLOW_ROLES: Record<string, true> = Object.fromEntries(
  ['buyer', 'rider', 'picker', 'packer', 'partner', 'store', 'ops', 'manager', 'admin', 'supplier', 'kitchen', 'pharmacy', 'pharmacist', 'finance', 'support'].map((r) => [r, true]),
);

// Map-match routes (always mounted — bus consumer needs them)
app.use(
  '/map-match',
  mapMatchRoutes({
    service: mapMatchService,
    valhallaUrl: process.env['VALHALLA_URL'],
    brokerConfigured: Boolean(env.KAFKA_BROKER),
    actor,
  }),
);
// Dark store routes (always mounted — demand helper used by dispatch)
app.use(
  '/darkstore',
  createDarkStoreRoutes({
    zones: async () => {
      const cells = await darkStoreDemandByCell();
      return [...cells.entries()].map(([cell, d]) => ({ cell, demand: d.orders }));
    },
    zoneDemand: async (cell) => (await darkStoreDemandByCell()).get(cell) ?? null,
    meta: async () => ({}),
  }),
);

// Versioned handler fork for GET /orders (2026-08-01 meta shape); legacy
// versions fall through to the module router below (API_VERSIONING.md).
// requireAuth: the fork itself never re-checks the caller (C1 audit fix —
// anonymous requests resolved buyerId=null → repository listed ALL orders).
app.get('/orders', requireAuth, ordersListFork);

// One travel-time source for the whole composition root. The detailed
// provider labels every answer ('road' from Valhalla, 'straight-line' when the
// engine is down or unconfigured) so no consumer can present a straight-line
// estimate as a road ETA.
const detailedEtaProvider = createDetailedEtaProvider({
  valhallaUrl: process.env['VALHALLA_URL'],
});

/** Throttle for the customer tracking relay (per rider). */
const RIDER_RELAY_MIN_INTERVAL_MS = 5_000;
const RIDER_RELAY_MAX_AGE_MS = 120_000;
const riderRelayAt = new Map<string, number>();
// Rider IDs are unbounded over a long-running process. Prune throttle entries
// for riders that have stopped sending locations instead of retaining them
// until the monolith restarts.
const riderRelayPruneTimer = setInterval(() => {
  const staleBefore = Date.now() - RIDER_RELAY_MAX_AGE_MS;
  for (const [riderId, lastAt] of riderRelayAt) {
    if (lastAt < staleBefore) riderRelayAt.delete(riderId);
  }
}, 60_000);
riderRelayPruneTimer.unref();

app.use('/orders', ordersPostLimiter, createOrderRoutes({
  ...orderStock,
  // Order routes mount before gateway creation; evaluate on each request.
  prepaidCheckoutEnabled: () => !!youpiProvider,
  // The legacy POST /orders must use the same live city, pin, fee and
  // serviceability authority as cart checkout; no demo-city price fallback.
  resolveDirectOrderPricing: (storeId, delivery) =>
    resolveLegacyDirectOrderPricing(
      storeId,
      {
        findStore: (id) => prisma.store.findUnique({
          where: { id },
          select: { citySlug: true },
        }),
        listCities: () => listCities({ kv: configKv }),
        cityDeliveryFeesEnabled: () => isFeatureEnabled('city_delivery_fees'),
        serviceabilityEnforced: () => isFeatureEnabled('serviceability_enforcement'),
        // The current fleet is still demo-only. Never charge production
        // demand surge from synthetic rider counts before real capacity
        // and zone attribution are independently verified.
        getSurgeMultiplier: async () =>
          env.NODE_ENV === 'production' ? 1 : (await currentSurgeStatus(await surgeDeps())).multiplier,
        // This callback runs after application initialization, when cartDeps
        // is built. Reuse its authoritative guard instead of duplicating it.
        assertCheckoutAllowed: (input) => cartDeps.assertCheckoutAllowed(input),
      },
      delivery,
    ),
  // ETERNAL_SPLIT: true when the store is a restaurant (Store.cuisine set).
  // A menu store has no pick floor — no picklist row, no picker claim.
  isMenuStore,
  isFeatureEnabled,
  // Illegal state-machine edges (e.g. PACKED → PICKING) are an operational
  // signal — status names only, no ids.
  onInvalidTransition: (from: string, to: string) => {
    incCounter('order_transition_failures_total', { from, to });
  },
  enforce: (u) => policyEnforcer({ role: u.role, sub: u.sub }),
  // A Support cancellation of a confirmed payment always requires a linked
  // refund-intent case, even when automatic refunds are feature-disabled. The
  // feature flag controls whether money moves, not whether the cancellation
  // receives an auditable authorization.
  assertSupportCancellationRefundAllowed: async (orderId: string, _actorId: string, caseId?: string) => {
    const payment = await getPaymentByOrderId(orderId);
    if (!payment || payment.status !== 'CONFIRMED') return;
    const supportCase = caseId ? await getCase(caseId).catch(() => null) : null;
    assertSupportRefundCaseAllowed(payment, supportCase);
  },
  // Rider delivery transitions are scoped to the rider's own assignment.
  assignedRiderOf: async (orderId: string) => (await getAssignment(orderId))?.riderId ?? null,
  getRiderFix: async (orderId: string) => {
    const a = await prisma.dispatchAssignment.findUnique({
      where: { orderId },
      select: { riderId: true },
    });
    if (!a?.riderId) return null;
    const loc = await getRiderLocation(a.riderId, { locationKv: redisTtlKv });
    return loc ? { lat: loc.lat, lng: loc.lng, updatedAt: loc.updatedAt } : null;
  },
  // Live customer ETA: travel time from the rider's fix to the drop-off,
  // with the mode it was computed in.
  etaProvider: detailedEtaProvider,
  // Phase 4: delivery OTP goes to the buyer through the shared notifier.
  notifyDeliveryOtp: async ({ orderId, buyerId, otp }) => {
    await notifier({
      userId: buyerId,
      type: 'ORDER',
      title: 'Delivery code',
      body: `Share this code with your rider: ${otp}`,
      data: { orderId, otp },
      deliverData: { orderId },
      priority: 'high',
      event: 'order.delivery_otp',
      wsData: { orderId },
      onError: (err) => logger.warn({ err, orderId }, 'Delivery OTP notification failed'),
    });
  },
  // P0: server-side private evidence storage for delivery proof photos. Reuses
  // the image pipeline without exposing proof bytes through the public CDN route.
  uploadProofEvidence: async ({ orderId, bytes, contentType }) => {
    const stored = await storeImage(
      {
        kv: redisKv,
        storage: imageStorage,
        baseUrl: process.env['CDN_URL'] ?? 'https://cdn.faltu.app',
        encoder: await loadWebpEncoder(),
      },
      { bytes, productId: orderId, contentType: contentType ?? 'image/jpeg', private: true },
    );
    return { url: `/orders/${orderId}/delivery-proof/photo/${stored.id}`, id: stored.id };
  },
  resolveProofEvidence: async (id: string) => {
    const record = await imageService.getRecord(id);
    if (!record?.private) return null;
    return { orderId: record.productId ?? '' };
  },
  readProofEvidence: async (id: string) => {
    const [record, bytes] = await Promise.all([imageService.getRecord(id), imageStorage.get(id)]);
    if (!record?.private || !bytes || !record.productId) return null;
    return {
      orderId: record.productId,
      bytes: Buffer.from(bytes),
      contentType: record.webp ? 'image/webp' : (record.contentType ?? 'application/octet-stream'),
    };
  },
  // Order-create idempotency is now durable (OrderCreationIdempotency table);
  // Redis is no longer on this path. Kept as a no-op seam for compatibility.
  idempotencyKv: undefined,
}));
let youpiProvider: YoupiProvider | undefined;
if (env.YOUPI_SANDBOX_ENABLED === '1') {
  if (env.NODE_ENV === 'production') {
    throw new Error('Experimental YouPI payment path is forbidden in production');
  }
  if (
    !env.YOUPI_API_URL || !env.YOUPI_CHECKOUT_ORIGIN || !env.YOUPI_MERCHANT_ID ||
    !env.YOUPI_MERCHANT_API_KEY || !env.YOUPI_WEBHOOK_SECRET || !env.YOUPI_RETURN_URL
  ) {
    throw new Error('All YOUPI_* gateway settings are required when sandbox checkout is enabled');
  }
  youpiProvider = createYoupiProvider({
    apiBase: env.YOUPI_API_URL,
    checkoutOrigin: env.YOUPI_CHECKOUT_ORIGIN,
    merchantId: env.YOUPI_MERCHANT_ID,
    apiKey: env.YOUPI_MERCHANT_API_KEY,
    webhookSecret: env.YOUPI_WEBHOOK_SECRET,
    returnUrl: env.YOUPI_RETURN_URL,
    allowLoopbackHttp: true,
  });
  logger.warn('Experimental YouPI checkout enabled: no automatic payment confirmation or refunds');
}
// Razorpay is no longer initialized for new orders. Preserve the historical
// provider schema and refund records for reconciliation; never delete ledger data.
const razorpayProvider: RazorpayProvider | undefined = undefined;
if (!youpiProvider) {
  logger.warn('Online checkout disabled: COD only until YouPI settlement/refunds are approved');
}

app.use(
  '/payments',
  (req, res, next) => (req.path === '/webhook' || req.path === '/youpi/webhook' ? webhookLimiter(req, res, next) : next()),
  // PSP webhook failures: any non-2xx webhook answer is a verification or
  // processing failure. Bounded outcome label — never ids or payment refs.
  (req, res, next) => {
    if (req.path === '/webhook' || req.path === '/youpi/webhook') {
      res.on('finish', () => {
        if (res.statusCode >= 400) {
          const outcome =
            res.statusCode === 401 || res.statusCode === 403
              ? 'unauthorized'
              : res.statusCode >= 500
                ? 'server_error'
                : 'rejected';
          incCounter('payment_webhook_failures_total', { outcome });
        }
      });
    }
    next();
  },
  // Refund-advice verdict distribution — the manual-review queue trigger
  // (refund-engine.ts: ML layer swap when MANUAL_REVIEW > 100/day, alert
  // HighManualReviewQueue). Count on the way out so the verdict body is ready.
  (req, res, next) => {
    if (req.method === 'GET' && req.path.endsWith('/refund-advice')) {
      const orig = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (body && typeof body === 'object' && 'verdict' in (body as Record<string, unknown>)) {
          incCounter('refund_verdicts_total', { verdict: String((body as { verdict: unknown }).verdict) });
        }
        return orig(body);
      }) as typeof res.json;
    }
    next();
  },
  (req, res, next) => {
    if (req.method === 'POST' && req.path === '/checkout') {
      void (async () => {
        try {
          if (await isFeatureEnabled('dpop_required')) {
            await requireDpop({
              proofKeyToJkt: async (token) => {
                const payload = await resolveSession(otpKv as unknown as SessionKv, token);
                return payload?.cnf?.jkt ?? null;
              },
              rememberJti: async (jti, ttlSec) =>
                (await redis.set(`faltu:dpop:jti:${jti}`, '1', 'EX', ttlSec, 'NX')) === 'OK',
            })(req, res, next);
          } else {
            next();
          }
        } catch (err) {
          next(err);
        }
      })();
      return;
    }
    next();
  },
  createPaymentRoutes({
    webhookSecret: env.PAYMENT_WEBHOOK_SECRET,
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    razorpay: razorpayProvider,
    youpi: youpiProvider,
    // Mock PSP fingerprint seam (FRAUD_DETECTION.md card velocity): real PSPs
    // return their own network token — swap this dep when one is configured.
    cardFingerprint: mockCardFingerprint,
    onCardUse: (fp, orderId) => recordCardUse(fp, orderId),
    // Audit C2: with a real PSP configured, payments are confirmed only via
    // the HMAC-verified webhook — client-side POST /payments/:id/confirm
    // would be free goods (no PSP order is ever created in the mock flow).
    // Never reactivate direct confirmation when all PSPs are disconnected.
    disableClientConfirm: true,
    disableLegacyWebhook: true,
    getOrder: async (orderId) => {
      const o = await getOrder(orderId);
      if (!o) return null;
      return { id: o.id, buyerId: o.buyerId, totalPaisa: o.totalPaisa, status: o.status, paymentMethod: o.paymentMethod };
    },
    onConfirmed: async (orderId, actorId) => {
      await advanceToPaymentConfirmed(orderId, actorId, orderStock);
    },
    onRefunded: async (orderId, actorId) => {
      await advanceToRefunded(orderId, actorId, orderStock);
    },
    onFailed: async (orderId, actorId) => {
      // PAYMENT_ARCHITECTURE.md 3DS table: payment.failed → cancel order,
      // release inventory. Payment already FAILED — orderStock.onOrderCancelled
      // skips the refund (payment not CONFIRMED).
      try {
        await cancelOrder(orderId, actorId, orderStock, { reason: 'Payment failed', code: 'OTHER' });
      } catch (error) {
        // Order status commits before its stock hook. A failed first attempt
        // may therefore leave CANCELLED with HARD stock still held. Only
        // swallow that case, then replay the original journalled stock intent.
        const current = await getOrder(orderId);
        if (current?.status !== 'CANCELLED') throw error;
      }
      await reconcileCommittedStockEffects(orderId, orderStock);
    },
    supportRefunds: supportRefundGate,
  }),
);
app.use('/inventory', catalogLimiter, createInventoryRoutes({ idempotencyKv }));
// ETERNAL_SPLIT supply (Hyperpure-shaped): receiving is the only writer of
// retail stock, injected as `restockLines` here so the supplier package never
// imports @faltu/modules/inventory (ADR-013).
app.use(
  '/supplier',
  createSupplierRoutes({
    applyReceipt: (storeId, lines, operationKey) =>
      restockLines(storeId, lines, undefined, operationKey),
    canManageStore,
    resolveReceiptStoreId: async (requestId, receiptId) => {
      // On a replay, authorize against the receipt that will actually be
      // returned, not an unrelated requestId supplied with the replay.
      const existing = await prisma.inboundReceipt.findUnique({
        where: { id: receiptId },
        select: { request: { select: { storeId: true } } },
      });
      if (existing) return existing.request.storeId;
      const request = await prisma.replenishmentRequest.findUnique({
        where: { id: requestId },
        select: { storeId: true },
      });
      return request?.storeId ?? null;
    },
    isMenuStore,
  }),
);
// ETERNAL_SPLIT retail media. Event ingestion best-effort increments Redis
// counters in-process; no Flink projection/dedupe consumer is deployed.
app.use(
  '/ads',
  createAdsRoutes({
    canManageStore,
    counters: async (storeId: string) => {
      const rows = await prisma.adCampaign.findMany({
        where: { storeId, status: 'ACTIVE' },
        select: { id: true },
      });
      const counts: Record<string, { impression: number; click: number }> = {};
      for (const { id } of rows) {
        const [imp, click] = await redis.mget(`faltu:ads:count:${id}:impression`, `faltu:ads:count:${id}:click`);
        counts[id] = { impression: Number(imp ?? 0), click: Number(click ?? 0) };
      }
      return counts;
    },
    onAdEvent: async (event, data) => {
      if (busEvents) void busEvents.emit(event, data).catch(() => undefined);
      const campaignId = (data as { campaignId?: string } | undefined)?.campaignId;
      if (campaignId && (event === 'ads:impression' || event === 'ads:click')) {
        const kind = event === 'ads:impression' ? 'impression' : 'click';
        try { await redis.incr(`faltu:ads:count:${campaignId}:${kind}`); } catch { /* best-effort */ }
      }
    },
  }),
);
app.use('/notifications', createNotificationRoutes({
  // Close a request that passed requireAuth just before a concurrent logout.
  isSessionActive: async (user) =>
    !user.jti || !(await isSessionRevoked(redisKv, user.jti)),
}));
app.use('/compliance', createComplianceRoutes());
app.use('/payouts', adminLimiter, createPayoutSettlementRoutes());
/** Account registration (passkey enrollment starts from here). */
app.post(
  '/auth/register',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { email, phone } = req.body as { email?: string; phone?: string };
    const canonicalPhone = phone ? normalizePhone(phone) : null;
    if (!email && !canonicalPhone) {
      throw new AppError(400, 'BAD_REQUEST', 'email or phone required');
    }
    if (phone && !canonicalPhone) {
      throw new AppError(400, 'BAD_REQUEST', 'phone required');
    }
    const existing = email
      ? await prisma.user.findFirst({ where: { email } })
      : await findUserByPhone(canonicalPhone as string);
    if (existing) {
      throw new AppError(409, 'ALREADY_REGISTERED', 'Account exists');
    }
    const user = await prisma.user.create({
      data: { email: email ?? null, phone: canonicalPhone, role: 'buyer' },
    });
    res.status(201).json({ userId: user.id, email: user.email, phone: user.phone });
  }),
);

const otpKv = {
  set: (k: string, v: string, ttlSec: number) => redis.set(k, v, 'EX', ttlSec),
  get: (k: string) => redis.get(k),
  del: (k: string) => redis.del(k),
  incr: (k: string) => redis.incr(k),
  expire: (k: string, ttlSec: number) => redis.expire(k, ttlSec),
  ttl: (k: string) => redis.ttl(k),
  eval: (script: string, numKeys: number, ...args: (string | number)[]) =>
    redis.eval(script, numKeys, ...args) as Promise<unknown>,
};

// Expose the session adapter to route-level utilities and tests. Global auth
// middleware is mounted above the route declarations, before any handler.
app.locals.sessionKv = otpKv;

/**
 * Phone identity lookup: canonical row first, then legacy bare-digits rows
 * (pre-canonicalization data). Legacy hits are read-compat only — creation
 * always writes the canonical form. Ambiguity (both representations exist)
 * resolves deterministically to the canonical row; see FALTU_AUTH_AUDIT.md.
 */
async function findUserByPhone(phone: string): Promise<{
  id: string;
  role: string;
  storeId?: string | null;
  phone: string | null;
  email?: string | null;
  deletedAt?: Date | null;
} | null> {
  const user = await prisma.user.findFirst({ where: { phone } });
  if (user) return user;
  const legacy = legacyPhoneVariants(phone)[0];
  return legacy ? prisma.user.findFirst({ where: { phone: legacy } }) : null;
}

/** Staff rows for store-scoped roles. Empty for everyone else. */
async function staffRowsFor(userId: string, role: string): Promise<{ storeId: string; active: boolean }[]> {
  if (!STORE_SCOPED_ROLES.has(role)) return [];
  return prisma.staff.findMany({
    where: { userId, role },
    select: { storeId: true, active: true },
    orderBy: { createdAt: 'asc' },
  });
}

/** Narrow prisma surface the partner flow needs (keeps auth-partner unit-testable). */
const partnerPrisma: PartnerPrisma = {
  user: {
    findFirst: (args) => prisma.user.findFirst(args),
    create: (args) => prisma.user.create(args),
  },
  store: {
    findMany: (args) => prisma.store.findMany(args),
    create: (args) => prisma.store.create(args),
  },
};

/** Fail before issuing an OTP when a production SMS provider is not configured. */
function assertSmsProviderReady(): void {
  assertOtpSmsAvailable(env.NODE_ENV, env.SMS_WEBHOOK_URL?.trim() || undefined);
}

/** Deliver the OTP; a 2xx response means the webhook accepted, not carrier delivery. */
async function sendOtpSms(phone: string, code: string): Promise<void> {
  const webhookUrl = env.SMS_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    assertSmsProviderReady();
    logger.info({ phone: maskPhone(phone) }, 'OTP issued in local development/test (no SMS webhook configured)');
    return;
  }

  try {
    await sendOtpSmsWebhook(webhookUrl, phone, code);
  } catch (err) {
    logger.warn({ err, phone: maskPhone(phone) }, 'OTP SMS provider request failed');
    throw err;
  }
}

/** Remove an undelivered challenge so a failed send cannot be verified. */
async function issueAndSendOtp(phone: string): Promise<void> {
  const code = await issueOtp(otpKv, phone);
  try {
    await sendOtpSms(phone, code);
  } catch (error) {
    try {
      await otpKv.del(otpChallengeKey(phone));
    } catch (cleanupError) {
      logger.error({ err: cleanupError, phone: maskPhone(phone) }, 'Failed to remove undelivered OTP challenge');
    }
    throw error;
  }
}

/** Server-driven OTP policy — the client renders the countdown, never decides. */
function otpPolicyResponse(remainingAttempts: number): Record<string, unknown> {
  return {
    ok: true,
    otpLength: OTP_POLICY.otpLength,
    expiresIn: OTP_POLICY.expiresIn,
    resendAfter: OTP_POLICY.resendAfter,
    remainingAttempts,
  };
}

app.post(
  '/auth/otp/send',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { phone?: string; role?: string };
    const phone = normalizePhone(body.phone ?? '');
    if (!phone) throw new AppError(400, 'BAD_REQUEST', 'phone required');
    assertSmsProviderReady();
    // Partner login: the server decides the mode (Swiggy's password-policy
    // probe). A phone with no restaurant yet is told to register.
    if ((body.role ?? '').trim() === 'partner') {
      const user = await findUserByPhone(phone);
      const pending = await readPendingPartner(otpKv, phone);
      if ((!user || user.role !== 'partner') && !pending) {
        throw new AppError(404, 'PARTNER_NOT_REGISTERED', 'No restaurant registered for this phone');
      }
    }
    // The documented 60s resend cooldown is enforced server-side as well as
    // by the client countdown: a UI bypass cannot issue another OTP inside it.
    const resendAllowed = await bumpPhoneLimit(otpKv, otpResendKey(phone), 1, OTP_POLICY.resendAfter);
    if (!resendAllowed) throw new AppError(429, 'OTP_RESEND_COOLDOWN', 'Please wait before requesting another OTP');
    const allowed = await bumpPhoneLimit(otpKv, otpSendKey(phone), OTP_LIMITS.SEND_MAX, OTP_LIMITS.SEND_TTL_SEC);
    if (!allowed) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests');
    const globalAllowed = await bumpPhoneLimit(otpKv, otpGlobalSendKey(), OTP_LIMITS.GLOBAL_SEND_MAX, OTP_LIMITS.SEND_TTL_SEC);
    if (!globalAllowed) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests');
    await issueAndSendOtp(phone);
    const used = Number((await otpKv.get(otpVerifyKey(phone))) ?? 0);
    res.json(otpPolicyResponse(Math.max(0, OTP_LIMITS.VERIFY_MAX - used)));
  }),
);

/**
 * Partner restaurant registration (Swiggy: phone -> OTP -> restaurant details).
 * Stages the details and sends the OTP; the account is created on verify.
 */
app.post(
  '/auth/partner/register',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    assertSmsProviderReady();
    const reg = await startPartnerRegistration({ prisma: partnerPrisma, kv: otpKv }, req.body);
    const allowed = await bumpPhoneLimit(otpKv, otpSendKey(reg.phone), OTP_LIMITS.SEND_MAX, OTP_LIMITS.SEND_TTL_SEC);
    if (!allowed) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests');
    const globalAllowed = await bumpPhoneLimit(otpKv, otpGlobalSendKey(), OTP_LIMITS.GLOBAL_SEND_MAX, OTP_LIMITS.SEND_TTL_SEC);
    if (!globalAllowed) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests');
    await issueAndSendOtp(reg.phone);
    logger.info({ phone: maskPhone(reg.phone) }, 'Partner registration staged');
    res.status(202).json(otpPolicyResponse(OTP_LIMITS.VERIFY_MAX));
  }),
);

app.post(
  '/auth/otp/verify',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { phone: rawPhone, code, role: rawRole } = req.body as { phone?: string; code?: string; role?: string };
    const phone = normalizePhone(rawPhone ?? '');
    if (!phone || !code) throw new AppError(400, 'BAD_REQUEST', 'phone and code required');
    const allowed = await bumpPhoneLimit(otpKv, otpVerifyKey(phone), OTP_LIMITS.VERIFY_MAX, OTP_LIMITS.VERIFY_TTL_SEC);
    if (!allowed) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP attempts');
    const ok = await checkOtp(otpKv, phone, code);
    if (!ok) throw new AppError(401, 'OTP_INVALID', 'Invalid or expired OTP');
    const requestedRole = rawRole?.trim() || 'buyer';

    if (requestedRole === 'partner') {
      const pending = await readPendingPartner(otpKv, phone);
      const existing = await findUserByPhone(phone);
      let partnerId: string;
      let createdStoreId: string | null = null;
      if (pending && !existing) {
        const created = await createPartnerWithStore({ prisma: partnerPrisma, kv: otpKv }, phone);
        partnerId = created.userId;
        createdStoreId = created.storeId;
      } else if (pending && existing?.role === 'partner') {
        // Existing partner adding another outlet (one login, many restaurants).
        createdStoreId = await createPartnerOutlet(partnerPrisma, existing.id, pending);
        await otpKv.del(pendingKey(phone));
        partnerId = existing.id;
      } else if (existing?.role === 'partner') {
        if (existing.deletedAt) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account is disabled');
        partnerId = existing.id;
      } else {
        throw new AppError(404, 'PARTNER_NOT_REGISTERED', 'No restaurant registered for this phone');
      }
      const outlets = await listPartnerOutlets(partnerPrisma, partnerId);
      const storeId = createdStoreId ?? outlets[0]?.id;
      if (!partnerAssignmentAllowsAuthentication(storeId)) {
        throw new AppError(403, 'PARTNER_NOT_REGISTERED', 'No active restaurant is registered for this account');
      }
      const { token, sessionId } = await createSession(otpKv as unknown as SessionKv, { sub: partnerId, role: 'partner', storeId: storeId ?? undefined });
      const refreshToken = await issueRefreshToken(otpKv, partnerId, sessionId, 'partner');
      setAuthCookies(res, token, refreshToken);
      res.json({ token, refreshToken, userId: partnerId, role: 'partner', storeId: storeId ?? null, outlets });
      return;
    }

    // acceptRoles constrains who may enter this app. It never sets the role.
    const accept = acceptedRoles(rawRole, (req.body as { acceptRoles?: unknown }).acceptRoles);
    const existing = await findUserByPhone(phone);
    const decision = decideOtpIdentity(accept, existing);
    if (decision === 'disabled') throw new AppError(403, 'ACCOUNT_DISABLED', 'This account is disabled');
    if (decision === 'role-mismatch') {
      throw new AppError(403, 'ROLE_MISMATCH', 'This phone is not authorized for this app');
    }
    let user = existing;
    if (decision === 'create-buyer') {
      user = await prisma.user.create({ data: { phone, role: 'buyer' } });
    }
    if (!user) throw new AppError(403, 'ROLE_MISMATCH', 'This phone is not authorized for this app');
    const assignment = classifyStaffAssignment(user.role, await staffRowsFor(user.id, user.role));
    if (!staffAssignmentAllowsAuthentication(user.role, assignment)) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has no active store assignment');
    let storeId: string | undefined;
    if (user.role === 'partner') {
      const store = await prisma.store.findFirst({ where: { partnerId: user.id }, select: { id: true } });
      storeId = store?.id;
      if (!partnerAssignmentAllowsAuthentication(storeId)) {
        throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
      }
      if (!partnerAssignmentAllowsAuthentication(storeId)) {
        throw new AppError(403, 'ACCOUNT_DISABLED', 'This partner account has no owned restaurant');
      }
    } else if (assignment.state === 'active') {
      storeId = assignment.storeId;
    }
    const { token, sessionId } = await createSession(otpKv as unknown as SessionKv, { sub: user.id, role: user.role, storeId });
    const refreshToken = await issueRefreshToken(otpKv, user.id, sessionId, user.role);
    setAuthCookies(res, token, refreshToken);
    res.json({ token, refreshToken, userId: user.id, role: user.role, storeId: storeId ?? null });
  }),
);

app.post(
  '/auth/refresh',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const refreshToken = (req.body as { token?: string })?.token || readCookie(req, REFRESH_COOKIE);
    if (!refreshToken) throw new AppError(400, 'BAD_REQUEST', 'token required');
    const session = await verifyRefreshToken(otpKv, refreshToken);
    if (!session) throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
    // Deleted account (Play/DPDP): the row is kept for FK integrity but the
    // session must not renew — this is the only server-side choke point.
    if (user.deletedAt) throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
    if (!refreshRoleMatches(session.role, user.role)) {
      // Legacy role-less refresh credentials and credentials issued under a
      // different role fail closed. Consume already happened; revoke siblings.
      if (session.jti) await revokeSessionFamily(otpKv, session.jti);
      throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
    }
    const assignment = classifyStaffAssignment(user.role, await staffRowsFor(user.id, user.role));
    if (!staffAssignmentAllowsAuthentication(user.role, assignment)) throw new AppError(401, 'OTP_INVALID', 'Invalid or expired refresh token');
    let storeId: string | undefined;
    if (user.role === 'partner') {
      const store = await prisma.store.findFirst({ where: { partnerId: user.id }, select: { id: true } });
      storeId = store?.id;
    } else if (assignment.state === 'active') {
      storeId = assignment.storeId;
    }
    // Rotate the opaque access credential while preserving the refresh family
    // identifier. This makes logout's deny-list apply to any successor token
    // minted in a concurrent refresh/logout race.
    const familyId = session.jti ?? randomUUID();
    // Invalidate the access token that was paired with the consumed refresh
    // credential, while preserving its family ID for logout-wide revocation.
    if (session.jti) await revokeSession(otpKv as unknown as SessionKv, session.jti);
    const { token, sessionId } = await createSession(otpKv as unknown as SessionKv, {
      sub: user.id,
      role: user.role,
      storeId,
      jti: familyId,
    });
    const nextRefresh = await issueRefreshToken(otpKv, user.id, familyId, user.role);
    setAuthCookies(res, token, nextRefresh);
    res.json({ token, refreshToken: nextRefresh, userId: user.id, role: user.role, storeId: storeId ?? null });
  }),
);

/**
 * Dev/local opaque-session mint without CLI. Dead in production; elsewhere dead unless
 * AUTH_DEV_LOGIN=1 (explicit opt-in — audit H1: NODE_ENV defaulted to
 * development, so any unconfigured deploy could mint admin tokens).
 * Body: { userId, role?, storeId? } — userId must exist in User table (or seed UUID).
 */
app.post(
  '/auth/dev-login',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    if (!devLoginEnabled(env.NODE_ENV, env.AUTH_DEV_LOGIN)) {
      throw new AppError(404, 'NOT_FOUND', 'Not found');
    }
    const body = (req.body ?? {}) as { userId?: string; role?: string; storeId?: string; cookie?: boolean };
    const userId = body.userId?.trim();
    if (!userId) {
      throw new AppError(400, 'BAD_REQUEST', 'userId required');
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found — seed DB or register first');
    }
    if (user.deletedAt) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account is disabled');
    // Role comes from the row. A client-supplied role that differs is a spoof, not a hint.
    const hinted = body.role?.trim();
    if (hinted && hinted !== user.role) {
      throw new AppError(403, 'ROLE_MISMATCH', 'role does not match this account');
    }
    const role = user.role;
    if (!ALLOW_ROLES[role]) {
      throw new AppError(400, 'BAD_REQUEST', `role must be one of: ${Object.keys(ALLOW_ROLES).join(', ')}`);
    }
    // A client storeId is a hint. It is used only when the database already
    // assigns that store to this user. Anything else is rejected.
    const hintedStore = body.storeId?.trim();
    let storeId: string | undefined;
    if (role === 'partner') {
      const owned = await prisma.store.findFirst({
        where: { partnerId: user.id, ...(hintedStore ? { id: hintedStore } : {}) },
        select: { id: true },
      });
      if (hintedStore && !owned) throw new AppError(403, 'FORBIDDEN', 'Not your store');
      storeId = owned?.id;
    } else if (STORE_SCOPED_ROLES.has(role)) {
      const rows = await staffRowsFor(user.id, role);
      const active = rows.filter((r) => r.active);
      const match = hintedStore ? active.find((r) => r.storeId === hintedStore) : active[0];
      if (!match) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account is not assigned to a store');
      storeId = match.storeId;
    }
    const { token } = await createSession(otpKv as unknown as SessionKv, { sub: user.id, role, storeId });
    // ADR-024: always set session+csrf cookies; `cookie: true` also proves the
    // flow in response shape (buyer-web cookie-mode demo). Bearer unchanged.
    setAuthCookies(res, token);
    res.json(
      body.cookie
        ? { ok: true, token, userId: user.id, role, storeId: storeId ?? null }
        : { token, userId: user.id, role, storeId: storeId ?? null },
    );
  }),
);
/**
 * POST /auth/logout — end the session for real.
 * Revokes the session id (every token minted for this login dies), drops the
 * presented refresh token, and clears the HttpOnly session + CSRF cookies.
 */
app.post(
  '/auth/logout',
  publicLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { token?: string; deviceToken?: unknown };
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
    if (body.deviceToken !== undefined) {
      const deviceToken = typeof body.deviceToken === 'string' ? body.deviceToken.trim() : '';
      if (!deviceToken || deviceToken.length > 512) {
        throw badRequest('deviceToken must be a non-empty string (≤ 512 chars)');
      }
      if (!user?.sub) {
        throw new AppError(401, 'UNAUTHORIZED', 'An authenticated session is required to remove a device token');
      }
      // Remove the caller's exact token mapping before revoking this session.
      // A stale logout retry can never delete a token that has since transferred
      // to a different account because deletion is scoped to userId + token.
      await deleteDeviceTokenOf(user.sub, deviceToken);
    }
    if (body.token) {
      await otpKv.del(`faltu:auth:refresh:${body.token}`);
    }
    // The session id lives in the token the caller presented (bearer or cookie).
    const presented =
      (req.headers['authorization']?.startsWith('Bearer ') ? req.headers['authorization'].slice(7) : undefined) ??
      readCookie(req, SESSION_COOKIE);
    if (presented) {
      const session = await resolveSession(otpKv as unknown as SessionKv, presented);
      const familyId = session?.jti ?? await resolveSessionFamily(otpKv as unknown as SessionKv, presented);
      if (familyId) {
        // Write the family deny-list marker so both current and future access
        // credentials and any refresh successor fail closed after logout.
        await revokeSessionFamily(otpKv, familyId);
      }
      // Always remove the exact access credential presented to logout.
      await revokeSession(otpKv as unknown as SessionKv, presented);
    }
    // Second pass closes the narrow race where a registration request passed
    // requireAuth before revocation and committed after the first deletion.
    if (body.deviceToken !== undefined && user?.sub) {
      await deleteDeviceTokenOf(user.sub, String(body.deviceToken).trim());
    }
    clearAuthCookies(res);
    res.json({ ok: true });
  }),
);
app.use(
  '/returns',
  publicLimiter,
  createReturnRoutes({
    requestReturn: (orderId, buyerId, reason, code, evidenceUrls) => {
      incCounter('returns_created_total', {});
      return requestReturn(orderId, buyerId, reason, orderStock, undefined, { code, evidence: evidenceUrls });
    },
    completeReturn: (orderId, actorId, refundAmountPaisa, restockItemIds) =>
      completeReturn(orderId, actorId, orderStock, refundAmountPaisa, restockItemIds),
    rejectOrder: (orderId: string, actorId: string, reason: string | undefined) =>
      rejectOrder(orderId, actorId, orderStock, reason),
    cancelReturn: (orderId: string, buyerId: string) =>
      cancelReturnRequest(orderId, buyerId, orderStock),
  }),
);
// Support cases: buyer ticket intake; intent from moderation's deterministic
// classifier (composition-root wiring — modules must not import siblings).
app.use(
  '/support',
  publicLimiter,
  createSupportRoutes({
    classify: async (text) => ({ intent: topTicketIntent(classifyTicket(text)) }),
    // Stage 1 W7: the case timeline reads the order's AUTHORITATIVE event log
    // (support must not import the order module — ADR-013).
    orderTimeline: async (orderId) => {
      const events = await listOrderEvents(orderId, { limit: 100 });
      return events.map((ev) => ({
        at: ev.createdAt,
        kind: 'order' as const,
        label: ev.toStatus,
        actorId: ev.actorId,
        ...(ev.note ? { note: ev.note } : {}),
      }));
    },
    // P0: a linked order needs real ownership — buyer, the rider's CURRENT
    // assignment, or an ops role. A shared store is not access.
    canAccessOrder: async (orderId, viewer) => {
      if (viewer.role === 'support' || viewer.role === 'admin') {
        // Same role matrix as the order-read routes, not an unconditional bypass.
        return policyEnforcer({ role: viewer.role, sub: viewer.id })('order', 'read');
      }
      if (viewer.role !== 'buyer' && viewer.role !== 'rider') return false;
      const order = await getOrder(orderId);
      if (!order) return false;
      if (viewer.role === 'buyer') return order.buyerId === viewer.id;
      return (await getAssignment(orderId))?.riderId === viewer.id;
    },
  }),
);
// Seed riders — least-load (+ distance when locations known) auto-assign
// Demo identities must never enter a production rider candidate pool.
// Real rider supply needs an approved persisted eligibility and store-coverage
// model; until then production cannot auto-dispatch.
const DISPATCH_RIDER_POOL = env.NODE_ENV === 'production' ? [] : [
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
];
// Surge peak-hour timezone: the anchor city's zone (multi-city config;
// timezone stays code-bound, so no Redis overlay read). Failure → undefined →
// dispatch falls back to server-local hour.
const SURGE_ANCHOR_CITY = 'gurgaon';
// Weather feed (DYNAMIC_PRICING.md weather_factor): Open-Meteo-compatible
// current-rain endpoint. Unset → dry surge (heuristic-only, prior behavior).
const WEATHER_FEED_URL = process.env['WEATHER_FEED_URL'];
const surgeWeatherAt = WEATHER_FEED_URL ? createHttpWeatherProvider({ baseUrl: WEATHER_FEED_URL }) : undefined;
const surgeTimeZone = async (): Promise<string | undefined> =>
  cityTimeZoneOr(SURGE_ANCHOR_CITY, undefined, 'city timezone resolve failed; server-local hour fallback');

// One surge deps assembly shared by every surge call site (seam, zone
// fallback, precompute writers, ops metrics) — stops the blocks drifting.
const surgeDeps = async () => ({
  riderPool: DISPATCH_RIDER_POOL,
  timeZone: await surgeTimeZone(),
  weatherAt: surgeWeatherAt,
  locationKv: { get: (k: string) => redis.get(k), set: async () => {} }, // readOnly: precompute must not write rider KV
  getStoreLocation: dispatchStoreLocation,
});
// Dark Store Location AI (C.5) demand seam: orders + GMV per store over the
// last 30 days, bucketed to H3 res-7 zones via store lat/lng — same zone
// resolution as Dispatch surge. Lazy per-process cache; wiped by restart.
const DARKSTORE_ZONE_RES = 7;
const DARKSTORE_WINDOW_DAYS = 30;
const darkStoreDemandByCell = (() => {
  let cache: Map<string, { orders: number; gmvPaisa: number }> | null = null;
  return async (): Promise<Map<string, { orders: number; gmvPaisa: number }>> => {
    if (cache) return cache;
    const since = new Date(Date.now() - DARKSTORE_WINDOW_DAYS * 86_400_000);
    const groups = await prisma.order.groupBy({
      by: ['storeId'],
      where: { createdAt: { gte: since } },
      _count: true,
      _sum: { totalPaisa: true },
    });
    const stores = await prisma.store.findMany({ select: { id: true, lat: true, lng: true } });
    const cellOfStore = new Map<string, string>();
    for (const s of stores) {
      if (s.lat != null && s.lng != null) {
        cellOfStore.set(s.id, latLngToCell(s.lat, s.lng, DARKSTORE_ZONE_RES));
      }
    }
    const cells = new Map<string, { orders: number; gmvPaisa: number }>();
    for (const g of groups) {
      const cell = cellOfStore.get(g.storeId);
      if (!cell) continue; // store without coords contributes no zone
      const cur = cells.get(cell) ?? { orders: 0, gmvPaisa: 0 };
      const count = g._count as unknown as { _all?: number } | number | undefined;
      cur.orders += typeof count === 'number' ? count : count?._all ?? 0;
      cur.gmvPaisa += g._sum.totalPaisa ?? 0;
      cells.set(cell, cur);
    }
    cache = cells;
    return cache;
  };
})();
const maskedContactProviderOptions =
  env.RIDER_MASKED_CALL_ENABLED === '1' && env.RIDER_MASKED_CALL_PRIVACY_APPROVED === '1'
    ? {
        tenantId: env.EXOTEL_LEADASSIST_TENANT_ID!,
        accountSid: env.EXOTEL_LEADASSIST_ACCOUNT_SID!,
        token: env.EXOTEL_LEADASSIST_TOKEN!,
        durationSeconds: env.EXOTEL_LEADASSIST_DURATION_SEC!,
      }
    : undefined;
const maskedContactAllocator = maskedContactProviderOptions
  ? createExotelLeadAssistAllocator(maskedContactProviderOptions)
  : undefined;
const maskedContactDeallocator = maskedContactProviderOptions
  ? (allocationId: string) =>
      deallocateExotelLeadAssistAllocation(maskedContactProviderOptions, allocationId)
  : undefined;

const maskedContactSessionCacheKey = (orderId: string, riderId: string) =>
  `dispatch:masked-contact:session:${orderId}:${riderId}`;
const maskedContactSessionIndexKey = (orderId: string) =>
  `dispatch:masked-contact:riders:${orderId}`;

/** Revoke one cached virtual number; Exotel's allocation TTL is the fallback. */
const revokeMaskedContactSession = async (orderId: string, riderId: string): Promise<void> => {
  const cacheKey = maskedContactSessionCacheKey(orderId, riderId);
  const raw = await redis.get(cacheKey);
  let allocationId: string | null = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { allocationId?: unknown };
      if (typeof parsed.allocationId === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(parsed.allocationId)) {
        allocationId = parsed.allocationId;
      }
    } catch {
      // Corrupt cache entry has no usable provider ID.
    }
  }

  if (allocationId && maskedContactDeallocator) {
    try {
      await maskedContactDeallocator(allocationId);
      logger.info(
        { orderId, riderId, providerAllocationId: allocationId },
        'Masked rider contact allocation revoked',
      );
    } catch {
      logger.warn(
        { orderId, riderId, providerAllocationId: allocationId },
        'Masked rider contact revocation failed; provider TTL remains the fallback',
      );
      return;
    }
  }
  await redis.del(cacheKey);
  await redis.srem(maskedContactSessionIndexKey(orderId), riderId);
};

/** Revoke every rider's virtual number when an order is reassigned or ends. */
revokeAllMaskedContactSessions = async (orderId: string): Promise<void> => {
  const indexKey = maskedContactSessionIndexKey(orderId);
  const riderIds = await redis.smembers(indexKey);
  for (const riderId of riderIds) {
    await revokeMaskedContactSession(orderId, riderId);
  }
  const remaining = await redis.scard(indexKey);
  if (remaining === 0) await redis.del(indexKey);
};

const dispatchDeps = {
  ...(maskedContactAllocator
    ? {
        /**
         * Masked calling never accepts client-supplied phone numbers. Resolve
         * both sides from the assigned active order, allocate one-way Exotel
         * GreenVN and cache only the virtual number + expiry for this rider/order.
         */
        createMaskedContactSession: async (riderId: string, orderId: string) => {
          const cacheKey = maskedContactSessionCacheKey(orderId, riderId);
          const indexKey = maskedContactSessionIndexKey(orderId);
          const lockKey = `${cacheKey}:lock`;
          const durationSeconds = env.EXOTEL_LEADASSIST_DURATION_SEC!;

          // Verify current assignment/status BEFORE returning any cached alias.
          const assignment = await prisma.dispatchAssignment.findUnique({
            where: { orderId },
            select: {
              riderId: true,
              order: {
                select: {
                  status: true,
                },
              },
            },
          });
          if (
            !assignment ||
            assignment.riderId !== riderId ||
            !isMaskedContactOrderStatus(assignment.order.status)
          ) {
            await revokeMaskedContactSession(orderId, riderId);
            throw new AppError(404, 'NOT_FOUND', 'Active delivery assignment not found');
          }

          const readCached = async () => {
            const raw = await redis.get(cacheKey);
            if (!raw) return null;
            try {
              const parsed = JSON.parse(raw) as {
                allocationId?: unknown;
                maskedNumber?: unknown;
                expiresAt?: unknown;
              };
              if (
                typeof parsed.allocationId === 'string' &&
                /^[A-Za-z0-9._:-]{1,160}$/.test(parsed.allocationId) &&
                typeof parsed.maskedNumber === 'string' &&
                isValidMaskedIndiaNumber(parsed.maskedNumber) &&
                typeof parsed.expiresAt === 'string' &&
                Date.parse(parsed.expiresAt) > Date.now()
              ) {
                return { maskedNumber: parsed.maskedNumber, expiresAt: parsed.expiresAt };
              }
            } catch {
              // Corrupt/expired cache entries are revoked; Redis contains no real phone data.
            }
            await revokeMaskedContactSession(orderId, riderId);
            return null;
          };

          const cached = await readCached();
          if (cached) return cached;

          // Limit provider allocation attempts per authenticated rider to
          // contain cost abuse (cached session reads do not consume this quota).
          const minuteBucket = Math.floor(Date.now() / 60_000);
          const rateKey = `dispatch:masked-contact:rate:${riderId}:${minuteBucket}`;
          const allocationAttempts = await redis.incr(rateKey);
          if (allocationAttempts === 1) await redis.expire(rateKey, 120);
          if (allocationAttempts > 3) {
            throw new AppError(429, 'RATE_LIMITED', 'Too many customer-call requests; retry shortly');
          }

          const lockToken = randomUUID();
          const lock = await redis.set(lockKey, lockToken, 'EX', 20, 'NX');
          if (lock !== 'OK') {
            throw new AppError(409, 'CONFLICT', 'Customer call session is being prepared; retry shortly');
          }
          try {
            const secondRead = await readCached();
            if (secondRead) return secondRead;

            // Re-read the assignment under the allocation lock so a concurrent
            // reassign/cancel cannot create a fresh alias for an obsolete rider.
            const current = await prisma.dispatchAssignment.findUnique({
              where: { orderId },
              select: {
                riderId: true,
                order: {
                  select: { status: true, buyer: { select: { phone: true } } },
                },
              },
            });
            if (
              !current ||
              current.riderId !== riderId ||
              !isMaskedContactOrderStatus(current.order.status)
            ) {
              throw new AppError(404, 'NOT_FOUND', 'Active delivery assignment not found');
            }

            const rider = await prisma.user.findUnique({
              where: { id: riderId },
              select: { phone: true, deletedAt: true },
            });
            const riderPhone = rider && rider.deletedAt === null && rider.phone
              ? normalizeIndiaE164(rider.phone)
              : null;
            const customerPhone = current.order.buyer.phone
              ? normalizeIndiaE164(current.order.buyer.phone)
              : null;
            if (!riderPhone || !customerPhone) {
              throw new AppError(503, 'UNAVAILABLE', 'Verified contact details are unavailable');
            }

            let allocation: { allocationId: string; maskedNumber: string };
            try {
              allocation = await maskedContactAllocator({
                connectionId: `faltu_${randomUUID().replace(/-/g, '')}`,
                riderPhone,
                customerPhone,
              });
            } catch {
              // Provider errors are intentionally sanitized; never log either number.
              throw new AppError(503, 'UNAVAILABLE', 'Masked customer calling is temporarily unavailable');
            }

            const expiresAt = new Date(Date.now() + durationSeconds * 1000).toISOString();
            const session = {
              allocationId: allocation.allocationId,
              maskedNumber: allocation.maskedNumber,
              expiresAt,
            };
            try {
              await redis.set(cacheKey, JSON.stringify(session), 'EX', durationSeconds);
              await redis.sadd(indexKey, riderId);
              await redis.expire(indexKey, durationSeconds);
            } catch {
              // A provider allocation without a durable cache/cleanup index must
              // not be returned to the rider or left active longer than needed.
              await redis.del(cacheKey).catch(() => undefined);
              await redis.srem(indexKey, riderId).catch(() => undefined);
              try {
                await maskedContactDeallocator?.(allocation.allocationId);
              } catch {
                logger.warn(
                  { riderId, orderId, providerAllocationId: allocation.allocationId },
                  'Unable to revoke an unpersisted masked-call allocation; provider TTL remains the fallback',
                );
              }
              throw new AppError(503, 'UNAVAILABLE', 'Masked customer-call session could not be stored');
            }

            // Close the provider-allocation race: if reassignment/cancellation
            // occurred while Exotel was allocating, revoke before returning.
            const latest = await prisma.dispatchAssignment.findUnique({
              where: { orderId },
              select: {
                riderId: true,
                order: { select: { status: true } },
              },
            });
            if (
              !latest ||
              latest.riderId !== riderId ||
              !isMaskedContactOrderStatus(latest.order.status)
            ) {
              await revokeMaskedContactSession(orderId, riderId);
              throw new AppError(404, 'NOT_FOUND', 'Active delivery assignment not found');
            }

            // Metadata-only audit: never log either party's phone or the dialed number.
            logger.info(
              { riderId, orderId, providerAllocationId: allocation.allocationId, expiresAt },
              'Masked rider contact session allocated',
            );
            return { maskedNumber: allocation.maskedNumber, expiresAt };
          } finally {
            // Compare-and-delete prevents an expired lock owner from deleting
            // a newer request's lock.
            await redis.eval(
              "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
              1,
              lockKey,
              lockToken,
            );
          }
        },
      }
    : {}),
  defaultRiderId: env.NODE_ENV === 'production' ? undefined : 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  riderPool: DISPATCH_RIDER_POOL,
  requireLiveRiderSignals: env.NODE_ENV === 'production',
  isPersistedRiderIdentity: async (riderId: string) => {
    const user = await prisma.user.findUnique({
      where: { id: riderId },
      select: { role: true, deletedAt: true },
    });
    return user?.role === 'rider' && user.deletedAt == null;
  },
  // Partner/manager writes must be bound to the target order's persisted store,
  // not only the storeId claim on the caller's token.
  canManageOrderStore,
  // Escalation history is capped at 50 rows. Batch-resolve orders and check
  // persisted ownership/staff assignments in bounded queries for list reads.
  canManageOrderStores: async (user: AuthPayload, orderIds: string[]) => {
    const targets = await prisma.order.findMany({
      where: { id: { in: [...new Set(orderIds)] } },
      select: { id: true, storeId: true },
    });
    const storeIds = [...new Set(targets.map((order) => order.storeId))];
    if (storeIds.length === 0) return [];

    let allowedStoreIds: Set<string>;
    if (user.role === 'partner') {
      const stores = await prisma.store.findMany({
        where: { id: { in: storeIds }, partnerId: user.sub },
        select: { id: true },
      });
      allowedStoreIds = new Set(stores.map((store) => store.id));
    } else if (user.role === 'manager') {
      const staff = await prisma.staff.findMany({
        where: {
          storeId: { in: storeIds },
          userId: user.sub,
          active: true,
          role: user.role,
          user: { is: { deletedAt: null } },
        },
        select: { storeId: true },
      });
      allowedStoreIds = new Set(staff.map((assignment) => assignment.storeId));
    } else {
      return [];
    }
    return targets.filter((order) => allowedStoreIds.has(order.storeId)).map((order) => order.id);
  },
  // Weather feed for the ops surge status/zones routes (fail-open; see
    // surgeWeatherAt above). Nested seams below pass it per-call.
    weatherAt: surgeWeatherAt,
    // Stage A4.4: high-priority push to the rider on a fresh assignment —
    // durable inbox + FCM/WS fan-out (same pattern as buyer status events).
    notifyRiderOnAssign: async (riderId: string, orderId: string) => {
      if (maskedContactDeallocator) {
        await revokeAllMaskedContactSessions(orderId).catch(() => {
          logger.warn({ orderId }, 'Unable to revoke prior rider contact allocations during reassignment');
        });
      }
      try {
        await notifier({
          userId: riderId,
          type: 'DISPATCH',
          title: 'New delivery assigned',
          body: `Pick up order ${orderId.slice(0, 8)}`,
          data: { orderId },
          deliverData: { orderId },
          priority: 'high',
          event: 'dispatch.assigned',
          wsData: { orderId },
          onError: (err) => logger.warn({ err, riderId, orderId }, 'Rider assign notification failed'),
        });
      } catch {
        // Push must never fail the assignment (the ledger is already written).
      }
    },
    // Delivery Matching surge seam — rule-based until a Dynamic Pricing service exists
    // With no independently verified live rider supply or city capacity,
    // production must not add a fabricated demand-based surcharge.
    getSurgeMultiplier: async () =>
      env.NODE_ENV === 'production' ? 1 : (await currentSurgeStatus(await surgeDeps())).multiplier,
    // Surge zone detection (CONTEXT.md SurgeEvent): per-store demand cells ×
    // idle supply per H3 res-7 zone; offer path consumes the store's zone value.
    getStoreLocation: dispatchStoreLocation,
    // Per-city surge peak bands (multi-city config): zone cell → containing
    // city (nearest anchor within radius + ~1km res-7 half-cell) → peakBands.
    peakBandsForCell: async (cell: string) => {
      try {
        const [lat, lng] = cellToLatLng(cell) as [number, number];
        const cities = await listCities({ kv: configKv });
        let best: { bands: typeof cities[number]['peakBands']; d: number } | null = null;
        for (const c of cities) {
          const d = haversineKm({ lat, lng }, { lat: c.lat, lng: c.lng });
          if (d <= c.radiusKm + 1 && (!best || d < best.d)) best = { bands: c.peakBands, d };
        }
        return best?.bands ?? null;
      } catch (err) {
        logger.warn({ err, cell }, 'peakBandsForCell resolve failed; default bands');
        return null;
      }
    },
    getZoneSurgeMultiplier: async (cell: string) => {
      // Check 5-min precomputed cache first (DYNAMIC_PRICING.md)
      const cacheKey = `surge:zone:${cell}`;
      const cached = await redis.get(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (parsed.multiplier != null) return parsed.multiplier;
        } catch {
          /* fall through to on-demand */
        }
      }
      // Fallback: compute on-demand
      const s = await zoneSurgeStatus(await surgeDeps());
      return s.zones.find((z) => z.cell === cell)?.multiplier ?? 1.0;
    },
    // Only local/demo flows get a synthetic anchor. Production offers require
    // persisted per-order store/drop-off coordinates in the dispatch module.
    storeAnchor: env.NODE_ENV === 'production' ? undefined : { lat: 28.4595, lng: 77.0266 },
    // Valhalla ETA seam (DELIVERY_MATCHING.md): road ETA when VALHALLA_URL
    // set; haversine straight-line proxy otherwise (fail-open).
    etaProvider: createEtaProvider({
      valhallaUrl: process.env['VALHALLA_URL'],
    }),
    locationKv: redisTtlKv,
    availabilityKv: redisTtlKv,
    geoIndexKv: redisGeoKv,
    h3IndexKv: redisGeoKv,
    surgeCacheKv: redisTtlKv,
    surgeAcceptanceKv: redisTtlKv,
    // Customer tracking: relay the rider's fix to the buyer of the order that
    // rider is working on — and to nobody else. Throttled so a fast-pinging
    // foreground service cannot flood the buyer's socket.
    onRiderLocation: async (riderId: string, loc: { lat: number; lng: number; updatedAt: string }) => {
      const now = Date.now();
      const last = riderRelayAt.get(riderId) ?? 0;
      if (now - last < RIDER_RELAY_MIN_INTERVAL_MS) return;
      riderRelayAt.set(riderId, now);
      const assignment = await prisma.dispatchAssignment.findFirst({
        where: {
          riderId,
          // The assignment row stays 'ASSIGNED' after the order ends — the
          // ORDER status is what says the delivery is still live.
          order: { status: { in: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'] } },
        },
        orderBy: { updatedAt: 'desc' },
        select: { order: { select: { id: true, buyerId: true, status: true } } },
      });
      const order = assignment?.order;
      if (!order) return;
      if (!['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status)) return;
      await bcast(userChannel(order.buyerId), 'location.updated', {
        orderId: order.id,
        riderId,
        lat: loc.lat,
        lng: loc.lng,
        updatedAt: loc.updatedAt,
      });
    },
    escalateToOps: async (orderId: string, reason: string, bestScore: number) => {
      incCounter('dispatch_escalations_total', { reason });
      logger.warn({ orderId, reason, bestScore }, 'Dispatch escalated to Ops: no good match');
      // In production: page on-call, create PagerDuty incident, etc.
    },
    // Stage 1 W5 dispatch telemetry: the module reports what happened, the
    // composition root counts it (the module never counts on its own).
    onDispatchSignal: async (signal: DispatchSignal) => {
      if (signal.kind === 'RIDER_OFFLINE') {
        incCounter('dispatch_rider_offline_total', {});
        logger.warn(
          { orderId: signal.orderId, riderId: signal.riderId },
          'Assigned rider offline mid-delivery — escalated to Ops',
        );
        return;
      }
      await revokeAllMaskedContactSessions(signal.orderId).catch(() => {
        logger.warn(
          { orderId: signal.orderId, previousRiderId: signal.previousRiderId, riderId: signal.riderId },
          'Unable to revoke prior rider contact allocation after dispatch reassignment',
        );
      });
      incCounter('dispatch_reassignments_total', {});
      logger.info(
        { orderId: signal.orderId, previousRiderId: signal.previousRiderId, riderId: signal.riderId },
        'Order reassigned to another rider',
      );
    },
    escalationKv: redisKv,
    getPenaltyCount: async (riderId: string) => {
      const raw = await redis.get(`dispatch:penalty:${riderId}`);
      return parseInt(raw ?? '0', 10) || 0;
    },
    penalizeOnTimeout: async (riderId: string, orderId: string) => {
      incCounter('dispatch_penalties_total', {});
      // Store penalty in Redis for score adjustment in future matches
      const key = `dispatch:penalty:${riderId}`;
      const current = parseInt((await redis.get(key)) ?? '0', 10);
      await redis.set(key, String(current + 1), 'EX', 86400); // 24h TTL
      logger.info({ riderId, orderId, penaltyCount: current + 1 }, 'Dispatch penalty applied for timeout');
    },
    busEvents,
    // Auto-dispatch cannot run against demo riders in live operations.
    // Restore only when real store-scoped rider supply + eligibility are verified.
    isFeatureEnabled: async (key: string) =>
      key === 'auto_dispatch' && env.NODE_ENV === 'production' ? false : isFeatureEnabled(key),
    transitionOrder: async (orderId: string, status: string, actorId: string) => {
      if (status === 'ASSIGNED') {
        incCounter('dispatch_assigns_total', {});
        // ponytail: no PACKED_at column — updatedAt is the PACKED write time (orders
        // aren't touched between PACKED and ASSIGNED). Enough to track the 60s p99 target.
        const before = await prisma.order.findUnique({
          where: { id: orderId },
          select: { updatedAt: true },
        });
        if (before) {
          observeDuration(
            'assignment_delay_seconds',
            {},
            (Date.now() - before.updatedAt.getTime()) / 1000,
          );
        }
      }
      const o = await transitionOrder(orderId, status, actorId, orderStock);
      if (!o) return null;
      return { id: o.id, status: o.status };
    },
  };

  app.use('/dispatch', (req, res, next) => {
    if (req.path.startsWith('/location')) {
      return locationIngestLimiter(req, res, next);
    }
    next();
  }, createDispatchRoutes(dispatchDeps) as never);
  readyOffer.run = (orderId) => createOffers(orderId, undefined, dispatchDeps);

app.get('/me', requireAuth, asyncHandler(async (req: Request, res: Response) => {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
  let profile: { name?: string; phone?: string; email?: string } = {};
  try {
    const row = await prisma.user.findUnique({
      where: { id: user.sub },
      select: { name: true, phone: true, email: true },
    });
    if (row) profile = { name: row.name ?? undefined, phone: row.phone ?? undefined, email: row.email ?? undefined };
  } catch {
    // ponytail: profile fields are best-effort; principal alone still answers
  }
  res.json({ ...user, ...profile });
}));

// Profile edit: display name + email only. Phone is identity — change needs OTP
// flow (not built); never allow PATCH to rewrite it.
app.patch('/me', requireAuth, asyncHandler(async (req: Request, res: Response) => {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
  const body = (req.body ?? {}) as { name?: unknown; email?: unknown };
  const data: { name?: string | null; email?: string | null } = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string') throw new AppError(400, 'BAD_REQUEST', 'name must be a string');
    const trimmed = body.name.trim();
    if (trimmed.length === 0) data.name = null;
    else if (trimmed.length > 60) throw new AppError(400, 'BAD_REQUEST', 'name must be 60 characters or fewer');
    else data.name = trimmed;
  }
  if (body.email !== undefined) {
    if (typeof body.email !== 'string') throw new AppError(400, 'BAD_REQUEST', 'email must be a string');
    const trimmed = body.email.trim().toLowerCase();
    if (trimmed.length === 0) data.email = null;
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) || trimmed.length > 254) {
      throw new AppError(400, 'BAD_REQUEST', 'email must be a valid address');
    } else data.email = trimmed;
  }
  if (Object.keys(data).length === 0) throw new AppError(400, 'BAD_REQUEST', 'nothing to update');
  if (data.email != null) {
    const taken = await prisma.user.findFirst({ where: { email: data.email, NOT: { id: user.sub } }, select: { id: true } });
    if (taken) throw new AppError(409, 'ALREADY_REGISTERED', 'Email already in use');
  }
  try {
    await prisma.user.update({ where: { id: user.sub }, data });
  } catch (e) {
    // Only a missing user is a 404 — DB outages/timeouts must surface as 500.
    if (e && typeof e === 'object' && 'code' in e && (e as { code?: unknown }).code === 'P2025') {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }
    throw e;
  }
  const row = await prisma.user.findUnique({
    where: { id: user.sub },
    select: { name: true, phone: true, email: true },
  });
  res.json({
    sub: user.sub,
    role: user.role,
    ...(user.restricted ? { restricted: true } : {}),
    name: row?.name ?? undefined,
    phone: row?.phone ?? undefined,
    email: row?.email ?? undefined,
  });
}));

// ADR-024: /auth/me works with bearer OR HttpOnly session cookie.
app.get('/auth/me', requireCookieAuth(otpKv as unknown as SessionKv), (req: Request, res: Response) => {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
  res.json({ sub: user.sub, role: user.role, ...(user.restricted ? { restricted: true } : {}) });
});

// Google Play / DPDP account deletion: buyer self-service from the in-app
// privacy screen. Same auth model as GET /auth/me (bearer or cookie + CSRF for
// cookie-authed mutations), requireUnrestricted so a risk-downgraded session
// can't wipe an account. Partners delete via ops, not this route.
app.delete(
  '/auth/me',
  requireCookieAuth(otpKv as unknown as SessionKv),
  requireUnrestricted,
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    if (user.role !== 'buyer') throw new AppError(403, 'FORBIDDEN', 'Only buyer accounts self-delete here');
    await deleteBuyerAccount(prisma, user.sub);
    clearAuthCookies(res);
    res.json({ ok: true });
  }),
);

// ROADMAP 150: live proof the policy matrix is mounted. Admin-only, limited.
app.get(
  '/policy/decide',
  adminLimiter,
  requireAuth,
  requireRole('admin'),
  (req: Request, res: Response) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const resource = req.query['resource'];
    const action = req.query['action'];
    if (resource === undefined || action === undefined) {
      throw badRequest('resource and action query params required');
    }
    const role = req.query['role'] !== undefined ? String(req.query['role']) : user.role;
    const decision = policyEnforcer({ role, sub: user.sub })(String(resource), String(action));
    res.json({ decision });
  },
);

// Ops dashboard aggregation legs (REALTIME_OPS_DASHBOARD.md): active orders
// by status + velocity + fleet/surge snapshot; alerts = SLA breach list.
app.get(
  '/ops/metrics',
  adminLimiter,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req: Request, res: Response) => {
    const [activeByStatus, velocity, fleet, surge] = await Promise.all([
      activeOrdersByStatus({ order: prisma.order }),
      orderVelocity({ order: prisma.order }),
      currentSurgeStatus(await surgeDeps()).catch((err: unknown) => {
        logger.warn({ err }, 'ops fleet leg failed; null section');
        return null;
      }),
      zoneSurgeStatus(await surgeDeps()).catch((err: unknown) => {
        logger.warn({ err }, 'ops surge leg failed; empty zones');
        return null;
      }),
    ]);
    res.json({
      activeByStatus,
      velocity,
      fleet: fleet
        ? { availableRiders: fleet.availableRiders, poolSize: fleet.poolSize, surgeMultiplier: fleet.multiplier }
        : null,
      topSurgeZones: surge ? surge.zones.slice(0, 3) : [],
      errors: httpErrorSnapshot(),
    });
  }),
);

app.get(
  '/ops/alerts',
  adminLimiter,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({
      slaBreaches: await slaBreaches({ order: prisma.order }),
      // Stage 1 W7: the money exceptions (stuck refunds, failed payments on
      // open orders) the refund ledger made visible.
      moneyExceptions: await moneyExceptions({ order: prisma.order, payment: prisma.payment }),
    });
  }),
);

// Catalog: /stores, /stores/:id/products, /catalog/search (Postgres; Typesense when allowed)
// Stage 18: store rating aggregates; Stage 24: product available stock
// Store details: fulfillment promise from the store's city anchor.
// ponytail: city list cached 30s; openNow is computed per call from the
// cached hours so it never lies across an open/close boundary — checkout
// re-checks hours authoritatively (assertCheckoutAllowed below).
let storeFulfillCache: {
  at: number;
  cities: Awaited<ReturnType<typeof listCities>>;
  citySlugByStoreId: Map<string, string | null>;
} | null = null;
async function getStoreFulfillment(storeId: string) {
  try {
    const now = Date.now();
    if (!storeFulfillCache || now - storeFulfillCache.at > 30_000) {
      const [cities, stores] = await Promise.all([
        listCities({ kv: configKv }),
        prisma.store.findMany({ select: { id: true, citySlug: true } }),
      ]);
      storeFulfillCache = {
        at: now,
        cities,
        citySlugByStoreId: new Map(stores.map((store) => [store.id, store.citySlug])),
      };
    }
    const citySlug = storeFulfillCache.citySlugByStoreId.get(storeId);
    // A configured-but-unresolvable city association must not fall through to
    // a different legacy default city; the admin must repair the mapping.
    const city = citySlug != null
      ? storeFulfillCache.cities.find((candidate) => candidate.slug === citySlug)
      : storeFulfillCache.cities.find((candidate) => candidate.defaultStoreId === storeId);
    if (!city) return null;
    return {
      etaMinutes: city.slaMinutes,
      openNow: isOpenAt(city.openLocal, city.closeLocal, new Date(), city.timezone),
      openLocal: city.openLocal,
      closeLocal: city.closeLocal,
      timezone: city.timezone,
      deliveryFeePaisa: city.deliveryFeePaisa,
      freeDeliveryAbovePaisa: city.freeDeliveryAbovePaisa,
    };
  } catch {
    return null;
  }
}
// Partner Owner's Hub: one scan covering the window + the equal-length
// window before it (deltas). Aggregation math lives in @faltu/modules/order.
// shortcut: caps at 20k rows/store/request — move to SQL aggregates if a
// store's order volume crosses that.
const storeReportFor = async (storeId: string, days: number): Promise<StoreReport> =>
  storeReportForStores([storeId], days);

/** Same report across several outlets (Swiggy "All Outlets" business card). */
const storeReportForStores = async (storeIds: string[], days: number): Promise<StoreReport> => {
  if (storeIds.length === 0) {
    return buildStoreReport([], Date.now(), days);
  }
  const nowMs = Date.now();
  // Operational home KPIs are a database aggregate, never derived from the
  // 200-card order window or the historical chart sample. Group outlets by
  // their own city timezone so partner "All Outlets" uses each local day.
  // Warm the shared city/timezone cache before resolving outlet metadata
  // concurrently. Otherwise a cold All Outlets request can issue one full
  // city/store lookup per outlet during the first report request.
  await getStoreFulfillment(storeIds[0]!);
  const storeTimeZones = await Promise.all(storeIds.map(async (storeId) => {
    const configuredTimeZone = (await getStoreFulfillment(storeId))?.timezone;
    let timeZone = 'Asia/Kolkata';
    if (configuredTimeZone) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: configuredTimeZone });
        timeZone = configuredTimeZone;
      } catch {
        // Invalid/missing outlet timezone must not make daily reporting fail.
      }
    }
    return { storeId, timeZone };
  }));
  const storesByTimeZone = new Map<string, string[]>();
  for (const entry of storeTimeZones) {
    const ids = storesByTimeZone.get(entry.timeZone) ?? [];
    ids.push(entry.storeId);
    storesByTimeZone.set(entry.timeZone, ids);
  }
  const todayGroups = (await Promise.all(
    [...storesByTimeZone.entries()].map(([timeZone, ids]) =>
      prisma.order.groupBy({
        by: ['status'],
        where: {
          storeId: { in: ids },
          createdAt: { gte: startOfLocalDay(nowMs, timeZone), lte: new Date(nowMs) },
        },
        _count: { _all: true },
        _sum: { totalPaisa: true },
      }),
    ),
  )).flat();
  const settledTodayRows = (await Promise.all(
    [...storesByTimeZone.entries()].map(([timeZone, ids]) =>
      prisma.order.findMany({
        where: {
          storeId: { in: ids },
          status: 'SETTLED',
          createdAt: { gte: startOfLocalDay(nowMs, timeZone), lte: new Date(nowMs) },
        },
        select: { id: true, totalPaisa: true },
      }),
    ),
  )).flat();
  const refundedToday = settledTodayRows.length
    ? await prisma.payment.findMany({
        where: { orderId: { in: settledTodayRows.map((row) => row.id) }, status: 'REFUNDED' },
        select: { orderId: true },
      })
    : [];
  const refundedOrderIds = new Set(refundedToday.map((row) => row.orderId));
  const refundedSettled = {
    settledCount: refundedOrderIds.size,
    settledTotalPaisa: settledTodayRows
      .filter((row) => refundedOrderIds.has(row.id))
      .reduce((sum, row) => sum + row.totalPaisa, 0),
  };
  const todayOps = buildTodayOpsSummary(todayGroups.map((group) => ({
    status: group.status,
    count: group._count._all,
    totalPaisa: group._sum.totalPaisa ?? 0,
  })), refundedSettled);
  const rows = await prisma.order.findMany({
    where: { storeId: { in: storeIds }, createdAt: { gte: new Date(nowMs - days * 2 * 86_400_000) } },
    select: { id: true, status: true, totalPaisa: true, createdAt: true },
    take: 20_000,
  });
  // Money returned to the buyer is not sales; SETTLED rows hide that, so
  // check the payment ledger for the settled ones only.
  const settledIds = rows.filter((r) => r.status === 'SETTLED').map((r) => r.id);
  const refunded = settledIds.length
    ? await prisma.payment.findMany({
        where: { orderId: { in: settledIds }, status: 'REFUNDED' },
        select: { orderId: true },
      })
    : [];
  return buildStoreReport(
    rows,
    nowMs,
    days,
    new Set(refunded.map((r) => r.orderId)),
    todayOps,
  );
};

app.use(
  createCatalogRoutes({
    isFeatureEnabled,
    getStoreRating: async (storeId) => {
      const s = await readStoreRating(storeId, ratingKv);
      if (!s) return null;
      return { average: s.average, count: s.count };
    },
    // Partner feedback view: scan the store's recent rateable orders, keep the
    // rated ones. Bounded probe (limit × 5, capped) — ratings are sparse.
    getOrderRatings: async (storeId, limit) => {
      const rows = await prisma.order.findMany({
        where: { storeId, status: { in: [...RATEABLE_STATUSES] } },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit * 5, 250),
        select: { id: true },
      });
      const items: {
        orderId: string;
        stars: number;
        comment: string | null;
        createdAt: string;
        reply?: string | null;
        repliedAt?: string | null;
      }[] = [];
      const ratings = await Promise.all(rows.map((row) => readRating(row.id, ratingKv)));
      for (let i = 0; i < rows.length; i++) {
        const r = ratings[i];
        if (r) {
          items.push({
            orderId: r.orderId,
            stars: r.stars,
            comment: r.comment,
            createdAt: r.createdAt,
            reply: r.reply ?? null,
            repliedAt: r.repliedAt ?? null,
          });
        }
        if (items.length >= limit) break;
      }
      return items;
    },
    // Zomato parity: verify the order belongs to the store, persist the reply
    // inside the rating blob (same KV key + TTL), return the updated item.
    replyOrderRating: async (storeId, orderId, reply) => {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { storeId: true },
      });
      if (!order || order.storeId !== storeId) return null;
      const rating = await readRating(orderId, ratingKv);
      if (!rating) return null;
      const updated = {
        ...rating,
        reply,
        repliedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveRating(updated, ratingKv);
      return {
        orderId: updated.orderId,
        stars: updated.stars,
        comment: updated.comment,
        createdAt: updated.createdAt,
        reply: updated.reply,
        repliedAt: updated.repliedAt,
      };
    },
    // Partner Owner's Hub: one scan covering the window + the equal-length
    // window before it (deltas). Aggregation math lives in @faltu/modules/order.
    // shortcut: caps at 20k rows/store/request — move to SQL aggregates if a
    // store's order volume crosses that.
    getStoreReport: storeReportFor,
    getBusinessReport: storeReportForStores,
    getCustomerOrderCounts: async (storeId, buyerIds) =>
      buyerOrderCounts(storeId, buyerIds),
    // Dish ratings (shot-6): rated orders probed like the feedback list, with
    // each rated order's items folded in — a dish's score is the average stars
    // of the rated orders that contained it, weighted by units. shortcut: KV
    // probe caps at 250 orders, same as the feedback scan.
    getDishRatings: async (storeId, limit) => {
      const rows = await prisma.order.findMany({
        where: { storeId, status: { in: [...RATEABLE_STATUSES] } },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit * 5, 250),
        select: { id: true },
      });
      // Batched reads: one concurrent readRating round + one findMany for all
      // items of the rated orders (was one round trip per order).
      const ratings = await Promise.all(rows.map((row) => readRating(row.id, ratingKv)));
      const ratedIds = rows.filter((_, i) => ratings[i]).map((r) => r.id);
      const allItems = ratedIds.length
        ? await prisma.orderItem.findMany({
            where: { orderId: { in: ratedIds } },
            select: { orderId: true, productId: true, quantity: true },
          })
        : [];
      const itemsByOrder = new Map<string, { productId: string; quantity: number }[]>();
      for (const it of allItems) {
        const arr = itemsByOrder.get(it.orderId) ?? [];
        arr.push({ productId: it.productId, quantity: it.quantity });
        itemsByOrder.set(it.orderId, arr);
      }
      const sums = new Map<string, { stars: number; units: number }>();
      for (let i = 0; i < rows.length; i++) {
        const r = ratings[i];
        if (!r) continue;
        const items = itemsByOrder.get(rows[i]!.id) ?? [];
        for (const item of items) {
          const entry = sums.get(item.productId) ?? { stars: 0, units: 0 };
          entry.stars += r.stars * Math.max(1, Math.floor(item.quantity));
          entry.units += Math.max(1, Math.floor(item.quantity));
          sums.set(item.productId, entry);
        }
      }
      const top = [...sums.entries()]
        .sort((x, y) => y[1].units - x[1].units)
        .slice(0, limit);
      if (top.length === 0) return [];
      const names = await prisma.product.findMany({
        where: { id: { in: top.map(([pid]) => pid) } },
        select: { id: true, name: true },
      });
      const nameById = new Map(names.map((p) => [p.id, p.name]));
      return top.map(([pid, s]) => ({
        productId: pid,
        name: nameById.get(pid) ?? null,
        avg: Math.round((s.stars / s.units) * 10) / 10,
        orders: s.units,
      }));
    },
    getAvailableByProduct: storeAvailableMap,
    getStoreFulfillment,
    isMenuStore,
  }),
);

// Cart + favorites: Redis-backed when REDIS_URL is up; in-process fallback if Redis fails
const cartRedisKv = redisKv;
configureCartKv(cartRedisKv);
configureFavoritesKv(cartRedisKv);
configurePinKv(cartRedisKv);
configurePinBookKv(cartRedisKv);

// City config + flags: built-in defaults + optional Redis overlay + Postgres SoT
app.use(
  '/config',
  adminLimiter,
  createConfigRoutes({
    kv: configKv,
    prisma,
    geoKv: storeGeoKv,
  }),
);

// Partner notification webhooks: admin CRUD; delivery fired from order transitions.
app.use(
  '/webhooks',
  adminLimiter,
  createWebhookRoutes({
    prisma,
    // audit H3: loopback/private webhook URLs (dev + demo smoke receivers)
    // are rejected in production; dev/test allows them.
    allowPrivateHosts: env.NODE_ENV !== 'production',
  }),
);

// Content moderation: Stage 1 pre-filter + policy engine + human review queue.
// Reply suggestions: local Ollama when LLM_ENABLED=1, else deterministic
// canned drafts inside the module.
app.use(
  '/moderation',
  adminLimiter,
  createModerationRoutes({
    prisma,
    onRegexMetric: (metric) => {
      incCounter(`moderation_regex_${metric.event}_total`, {});
      setGauge('moderation_regex_workers_active', {}, metric.activeWorkers);
      setGauge('moderation_regex_workers_queued', {}, metric.queuedWorkers);
      if (metric.durationMs !== undefined) {
        observeDuration(
          'moderation_regex_worker_duration_seconds',
          { outcome: metric.event },
          metric.durationMs / 1_000,
        );
      }
      if (metric.queueWaitMs !== undefined) {
        observeDuration(
          'moderation_regex_worker_queue_wait_seconds',
          {},
          metric.queueWaitMs / 1_000,
        );
      }
    },
    llm:
      env.LLM_ENABLED === '1'
        ? async (text: string) => {
            const res = await llmGateway.generate({
              feature: 'reply-suggestions',
              messages: [
                {
                  role: 'system',
                  content:
                    'You are a support agent. Given a customer message, reply with exactly 3 draft responses as a JSON array of strings. Only output the JSON array.',
                },
                { role: 'user', content: text },
              ],
            });
            return res.text;
          }
        : undefined,
  }),
);

// Single store/city lookup seam for cart quote and checkout. Neither the
// client city hint nor a legacy Gurgaon default may choose live delivery fees.
const checkoutCityDeps = {
  findStore: (id: string) => prisma.store.findUnique({
    where: { id },
    select: { citySlug: true },
  }),
  listCities: () => listCities({ kv: configKv }),
};
const cartDeps = {
  // Local/demo fallback only; production requires persisted store resolution.
  defaultCitySlug: 'gurgaon',
  checkoutQuoteKv: idempotencyKv,
  quoteOrderPricing: (input: Parameters<typeof createOrder>[0]) => quoteOrderPricing(input),
  claimCheckoutOrder: claimCheckoutOrder as (b: string, k: string, h: string) => Promise<unknown>,
  commitCheckoutOrder,
  releaseCheckoutOrder,
  recoverCheckoutOrder: recoverCheckoutOrder as (b: string, k: string, h: string) => Promise<unknown>,
  lookupCommittedCheckoutOrder,
  isFeatureEnabled,
  getAvailableForCart: storeAvailableMap,
  /** SOFT hold on cart add (CONTEXT §4); AVAILABLE → per-holder SOFT w/ TTL. */
  softReserveStock: async (storeId: string, lines: { productId: string; quantity: number }[], holderKey?: string) =>
    softReserveLines(storeId, lines, SOFT_HOLD_MS, holderKey),
  /** Best-effort SOFT → AVAILABLE on cart remove/abandon (own holder only). */
  releaseSoftStock: async (storeId: string, lines: { productId: string; quantity: number }[], holderKey?: string) =>
    releaseSoftLines(storeId, lines, holderKey),
  // One server-owned mapping, used when city is missing and for validation
  // when the buyer or saved pin supplied an explicit city.
  resolveStoreCity: (storeId: string) =>
    resolveCheckoutStoreCity(storeId, checkoutCityDeps),
  assertStoreCityMatches: (storeId: string, citySlug: string) =>
    assertCheckoutStoreCityMatch(storeId, citySlug, checkoutCityDeps),
  getCityDeliveryFees: async (citySlug: string) => {
    try {
      const city = await getCity(citySlug, { kv: configKv });
      return {
        deliveryFeePaisa: city.deliveryFeePaisa,
        freeDeliveryAbovePaisa: city.freeDeliveryAbovePaisa,
      };
    } catch {
      return null;
    }
  },
  /** DYNAMIC_PRICING.md — live rule-based surge (dispatch), fee itemization at checkout. */
  getSurgeMultiplier: async () =>
    env.NODE_ENV === 'production'
      ? 1
      : (await currentSurgeStatus({ timeZone: await surgeTimeZone(), weatherAt: surgeWeatherAt })).multiplier,
  /** Stage 15: lookup promo (min subtotal enforced in createOrder). */
  resolvePromo: async ({ code }: { code: string }) => {
    try {
      const p = await getPromo(code, { kv: configKv });
      return {
        code: p.code,
        freeDelivery: p.kind === 'free_delivery',
        discountPaisa: p.kind === 'fixed_discount' ? p.discountPaisa : 0,
        discountPercent: p.kind === 'percent_discount' ? p.discountPercent : 0,
        minSubtotalPaisa: p.minSubtotalPaisa,
        description: p.description,
      };
    } catch {
      return null;
    }
  },
  /** Stage 8 lite: closed city or pin outside radius → 409 */
  assertCheckoutAllowed: async ({
    citySlug,
    storeId,
    lat,
    lng,
  }: {
    citySlug: string;
    storeId: string;
    lat?: number;
    lng?: number;
  }) => {
    let city;
    try {
      city = await getCity(citySlug, { kv: configKv });
    } catch {
      throw conflict(`Unknown city: ${citySlug}`, { code: 'CITY_NOT_FOUND', citySlug });
    }
    // require_pin flag (SERVICEABILITY.md): pin is mandatory at checkout;
    // without it the city anchor would bypass the range check entirely.
    if (lat == null || lng == null) {
      const rp = await isFeatureEnabled('require_pin');
      if (rp) {
        throw new AppError(400, 'PIN_REQUIRED', 'lat/lng required at checkout', { citySlug });
      }
      // No pin → use city anchor so only open-hours is enforced
    }
    const pinLat = lat ?? city.lat;
    const pinLng = lng ?? city.lng;
    const result = await checkServiceability(
      { lat: pinLat, lng: pinLng, citySlug, storeId },
      { kv: configKv, prisma, geoKv: storeGeoKv },
    );
    const hit =
      result.hits.find((candidate) => candidate.storeId === storeId) ??
      result.hits.find((candidate) => candidate.citySlug === citySlug) ??
      result.best;
    if (!hit) {
      throw conflict('This store is not configured for delivery at the selected address', {
        code: 'NOT_SERVICEABLE',
        citySlug,
        storeId,
      });
    }
    // Explicit pin first — range is independent of hours
    if (lat != null && lng != null && hit.distanceKm > hit.radiusKm) {
      throw conflict('Location is outside delivery range', {
        code: 'NOT_SERVICEABLE',
        citySlug,
        distanceKm: hit.distanceKm,
        radiusKm: hit.radiusKm,
      });
    }
    if (!hit.openNow) {
      throw conflict('Store is closed for delivery right now', {
        code: 'STORE_CLOSED',
        citySlug,
        openLocal: hit.openLocal,
        closeLocal: hit.closeLocal,
      });
    }
  },
  assertRestaurantSellable: async (storeId: string, productIds: string[]) => {
    await assertRestaurantProductsSellable(storeId, productIds);
  },
  createOrder: (
    input: Parameters<typeof createOrder>[0],
    expectedPricingFingerprint?: string,
    creationIdempotency?: { key: string; payloadHash: string; claimId: string },
  ) => {
    incCounter('orders_total', {});
    return createOrder(input, orderStock, expectedPricingFingerprint, creationIdempotency);
  },
  listRecentOrdersForReorder: async (buyerId: string, limit: number) => {
    const history = await listOrders(buyerId);
    return history
      .slice(0, limit)
      .map((o) => ({
        orderId: o.id,
        storeId: o.storeId,
        status: o.status,
        createdAt: o.createdAt,
        items: o.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      }));
  },
  getOrderLinesForReorder: async ({
    buyerId,
    orderId,
  }: {
    buyerId: string;
    orderId?: string;
  }) => {
    if (orderId) {
      const o = await getOrder(orderId);
      if (!o || o.buyerId !== buyerId) return null;
      return {
        orderId: o.id,
        storeId: o.storeId,
        items: o.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      };
    }
    const history = await listOrders(buyerId);
    const withItems = history.filter((o) => o.items.length > 0);
    const preferred =
      withItems.find((o) => o.status === 'DELIVERED') ??
      withItems.find((o) => o.status === 'RETURNED') ??
      withItems[0];
    if (!preferred) return null;
    return {
      orderId: preferred.id,
      storeId: preferred.storeId,
      items: preferred.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
      })),
    };
  },
  // Production COD-only until a bank-verifiable online PSP is approved.
  // Non-production YouPI testing requires the explicit sandbox boot flag.
  prepaidCheckoutEnabled: !!youpiProvider,
  // ponytail: checkout idempotency — prevent double-tap creating duplicate orders.
  idempotencyKv,
};

app.use('/cart', cartLimiter, createCartRoutes(cartDeps));

// Buyer AI surfaces (ECOSYSTEM_SERVICES.md :3029): assistant plan (buyer-web
// "AI plan" button, api-client `assistantPlan`), suggest + voice-intent
// (buyer-mobile useAI/useVoiceSession). LLM_ENABLED=1 → gateway (budgets above),
// else deterministic — both paths identical degraded output.
const defaultStoreId = async (): Promise<string | null> => {
  try {
    const cities = await listCities({ kv: configKv });
    return cities.find((c) => c.defaultStoreId)?.defaultStoreId ?? null;
  } catch {
    return null;
  }
};
const aiDeps: AiDeps = {
  gateway: llmGateway,
  llmEnabled: env.LLM_ENABLED === '1',
  search: async (storeId, opts) => {
    const r = await searchProducts(storeId, { q: opts.q, limit: opts.limit, maxPricePaisa: opts.maxPricePaisa });
    return { products: r.products };
  },
  defaultStoreId,
};
app.use('/assistant', aiLimiter, requireAuth, createAssistantRoutes(aiDeps));
app.use('/ai', aiLimiter, createAiRoutes(aiDeps));

// Spark — partner console assistant over real facts (report/ratings/bestseller).
const sparkDeps: SparkDeps = {
  report: storeReportFor,
  ratingSummary: async (storeId) => readStoreRating(storeId, ratingKv),
  topDishes: async (storeId, days, take) => topProducts(storeId, days, take),
  gateway: llmGateway,
  llmEnabled: env.LLM_ENABLED === '1',
};
app.use('/spark', aiLimiter, requireAuth, createSparkRoutes(sparkDeps));

// Stage 19: buyer favorites (Redis `faltu:favorites:{userId}`)
// Stage 36: attach product names from catalog on list
// Stage 48: stock-aware favorites→cart via cartDeps
app.use(
  '/favorites',
  createFavoritesRoutes({
    cartDeps,
    resolveProductNames: async (productIds) => {
      if (productIds.length === 0) return {};
      const rows = await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true },
      });
      const out: Record<string, string> = {};
      for (const r of rows) out[r.id] = r.name;
      return out;
    },
  }),
);

// Analytics ingest (ANALYTICS_INSTRUMENTATION.md): client SDK batches land
// here — schema-validated, PII re-scrubbed server-side, then mirrored onto
// the faltu.analytics bus topic (warehouse projection stays out of scope).
app.post(
  '/analytics/events',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { accepted, rejected } = validateEventBatch(req.body);
    for (const e of accepted) {
      analyticsEvent(e.event, e);
    }
    res.status(202).json({ accepted: accepted.length, rejected });
  }),
);

// Catch-all for unmatched routes — keep every 404 in the AppError envelope.
app.use((req, res) => {
  res.status(404).json(notFound(`Route ${req.method} ${req.path}`).toJson());
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  // Never turn an oversized signed webhook (or any oversized JSON payload)
  // into a misleading 500. Do not echo any request contents or parser input.
  if ((err as Error & { type?: string }).type === 'entity.too.large') {
    res.status(413).json(new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the configured limit').toJson());
    return;
  }
  // JSON body-parse failures must surface as 400s in the AppError envelope
  // (docs/ERROR_HANDLING.md) instead of a 500.
  if ((err as NodeJS.ErrnoException & { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json(new AppError(400, 'INVALID_JSON', err.message).toJson());
    return;
  }
  // Operational failure counters — bounded codes only (no order ids, no
  // payment references, no customer data).
  const failure = operationalFailureCounter(err);
  if (failure) incCounter(failure.name, failure.labels);
  if (err instanceof AppError) {
    logger.warn({ err }, 'Application error');
    if (err.headers) {
      for (const [name, value] of Object.entries(err.headers)) {
        res.set(name, value);
      }
    }
    res.status(err.statusCode).json(err.toJson());
    return;
  }
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
});

// 5-min zone surge precompute cache (DYNAMIC_PRICING.md)
const SURGE_PRECOMPUTE_INTERVAL_MS = 5 * 60 * 1000;
let surgePrecomputeTimer: ReturnType<typeof setInterval> | null = null;


// Outbound webhook outbox worker (WEBHOOKS_REFERENCE.md §4). PostgreSQL
// SKIP LOCKED and renewable per-delivery leases coordinate replicas; each
// replica processes one bounded batch at a time.
const WEBHOOK_WORKER_INTERVAL_MS = 2_000;
let webhookWorkerTimer: ReturnType<typeof setInterval> | null = null;
const backgroundJobs = createBackgroundJobs((name, err) => logger.error({ name, err }, 'Background job failed'));
// Internal refund → order side-effect outbox. DB row locks/leases coordinate
// replicas; Redis is deliberately not a dependency for this recovery path.
const REFUND_ORDER_OUTBOX_INTERVAL_MS = 2_000;
let refundOrderOutboxTimer: ReturnType<typeof setInterval> | null = null;

// Acceptance-SLA sweeper (ORDER_STATE_MACHINE.md) — cancels orders the store
// never accepted within 90s. Batched per tick so a backlog cannot stall the loop.
const ACCEPT_SWEEP_INTERVAL_MS = 15_000;
const SOFT_HOLD_SWEEP_INTERVAL_MS = 15_000;
let acceptSweepTimer: ReturnType<typeof setInterval> | null = null;
let softHoldSweepTimer: ReturnType<typeof setInterval> | null = null;

function startSurgePrecompute() {
  if (surgePrecomputeTimer) return;
  surgePrecomputeTimer = backgroundJobs.interval('surge', async () => {
    try {
      const cached = await precomputeZoneSurgeCache({
        ...(await surgeDeps()),
        surgeCacheKv: redisTtlKv,
      });
      if (cached > 0) {
        logger.debug({ cached }, 'Zone surge cache updated');
      }
    } catch (err) {
      logger.warn({ err }, 'Zone surge precompute failed');
    }
  }, SURGE_PRECOMPUTE_INTERVAL_MS);
}

function startRefundOrderOutboxWorker() {
  if (refundOrderOutboxTimer) return;
  refundOrderOutboxTimer = backgroundJobs.interval('refund-order-outbox', async () => {
    try {
      const handled = await processRefundOrderSideEffects(orderStock);
      if (handled > 0) logger.info({ handled }, 'Refund order outbox processed rows');
    } catch (err) {
      logger.error({ err }, 'Refund order outbox worker failed');
    }
  }, REFUND_ORDER_OUTBOX_INTERVAL_MS);
  refundOrderOutboxTimer.unref?.();
}
function startWebhookWorker() {
  if (webhookWorkerTimer) return;
  webhookWorkerTimer = backgroundJobs.interval('webhook', async () => {
    // The scheduler caps this replica at one batch. PostgreSQL row leases
    // continue coordinating independent replicas.
    try {
      const handled = await processWebhookDeliveries({
        prisma,
        allowPrivateHosts: env.NODE_ENV !== 'production',
      });
      if (handled > 0) logger.debug({ handled }, 'Webhook outbox worker processed rows');
    } catch (err) {
      logger.warn({ err }, 'Webhook outbox worker failed');
    }
  }, WEBHOOK_WORKER_INTERVAL_MS);
  webhookWorkerTimer.unref?.();
}

// E2 — outbox from PG: order_events is append-only, so a polling publisher
// mirrors every transition to the bus as `order.transitions`. Cursor kept in
// Redis so restarts resume instead of re-publishing. Duplicate-safe by design
// (mirror bus; consumers filter by (orderId, from, to, at)).
//
// Two safety properties this publisher must hold:
//  1. Single publisher per tick — otherwise every monolith replica sweeps and
//     re-publishes the same batch (duplicate storm). Guarded by a Redis NX lock.
//  2. Lossless cursor — a bare createdAt cursor drops events that share the
//     batch's last millisecond. The cursor is now `createdAtMs|id` (keyset).
const ORDER_EVENTS_BUS_INTERVAL_MS = 5_000;
const ORDER_EVENTS_BUS_BATCH = 200;
const ORDER_EVENTS_CURSOR_KEY = 'faltu:bus:order-events-cursor';
const ORDER_EVENTS_LOCK_KEY = 'faltu:bus:order-events-lock';
const ORDER_EVENTS_LOCK_TTL_SEC = 30;
const ADVANCE_ORDER_EVENTS_CURSOR_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SET', KEYS[2], ARGV[2])
  return 1
end
return 0
`;
let orderEventsBusTimer: ReturnType<typeof setInterval> | null = null;

async function publishOrderEventsToBus(): Promise<void> {
  if (!busProducer) return;
  const token = randomUUID();
  let acquired: string | null = null;
  try {
    acquired = await redis.set(ORDER_EVENTS_LOCK_KEY, token, 'EX', ORDER_EVENTS_LOCK_TTL_SEC, 'NX');
  } catch {
    return; // Redis unavailable — skip this tick, cursor stays durable
  }
  if (acquired !== 'OK') return; // another replica is publishing
  try {
    // A failed read is not an absent cursor. Retry on the next tick rather
    // than replaying the entire history during a transient Redis failure.
    const raw = await redis.get(ORDER_EVENTS_CURSOR_KEY);
    const cursor = parseOrderEventsCursor(raw);
    const rows = await prisma.orderEvent.findMany({
      where: orderEventsKeysetWhere(cursor),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: ORDER_EVENTS_BUS_BATCH,
    });
    if (rows.length === 0) return;
    for (const row of rows) {
      await busProducer.publish(BUS_TOPIC, {
        event: 'order.transitions',
        data: {
          orderId: row.orderId,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          actorId: row.actorId,
          note: row.note ?? undefined,
          at: row.createdAt.toISOString(),
        },
      });
    }
    const last = rows[rows.length - 1]!;
    // A slow publisher may have lost its lease. Do not overwrite the cursor
    // advanced by a newer owner. The ownership check and write are atomic.
    const advanced = await redis.eval(
      ADVANCE_ORDER_EVENTS_CURSOR_SCRIPT, 2, ORDER_EVENTS_LOCK_KEY,
      ORDER_EVENTS_CURSOR_KEY, token, serializeOrderEventsCursor(last.createdAt.getTime(), last.id),
    );
    if (Number(advanced) !== 1) logger.warn('Order-events publisher lost lease before cursor advance');
  } finally {
    // Release only our own lock; a failed release is covered by the TTL.
    try {
      await redis.eval(RELEASE_JOB_LEASE_SCRIPT, 1, ORDER_EVENTS_LOCK_KEY, token);
    } catch {
      /* TTL will clear it */
    }
  }
}

function startOrderEventsBusPublisher() {
  if (orderEventsBusTimer || !env.KAFKA_BROKER) return;
  orderEventsBusTimer = backgroundJobs.interval('order-events', async () => {
    try {
      await publishOrderEventsToBus();
    } catch (err) {
      logger.warn({ err }, 'Order-events bus publisher failed');
    }
  }, ORDER_EVENTS_BUS_INTERVAL_MS);
}

function startAcceptanceSweep() {
  if (acceptSweepTimer) return;
  acceptSweepTimer = backgroundJobs.interval('acceptance', async () => {
    await runWithRedisJobLease(
      redis, logger,
      'faltu:jobs:accept-sweep-lock',
      30,
      'Acceptance SLA sweep failed',
      async () => {
        const expired = await expireUnacceptedOrders(orderStock);
        if (expired > 0) logger.warn({ expired }, 'Cancelled orders the store never accepted');
      },
    );
  }, ACCEPT_SWEEP_INTERVAL_MS);
}

function startSoftHoldSweep() {
  if (softHoldSweepTimer) return;
  softHoldSweepTimer = backgroundJobs.interval('soft-holds', async () => {
    await runWithRedisJobLease(
      redis, logger,
      'faltu:jobs:soft-hold-sweep-lock',
      30,
      'Soft-hold sweep failed',
      async () => {
        const expired = await expireSoftReservations();
        if (expired > 0) logger.debug({ expired }, 'Expired soft holds');
      },
    );
  }, SOFT_HOLD_SWEEP_INTERVAL_MS);
}

// Dispatch watchdog (dispatch.reofferStuckOrders, E2E_TEST_PLAN F4): re-offers
// PACKED orders whose whole offer pool lapsed with nobody re-requesting — the
// lazy expiry only runs when someone touches the offer path. Re-offers an
// order at most 3×OFFER_TTL apart (90s); unstaffable orders keep the ops
// escalation their first empty pool produced (5-min dedupe inside).
const DISPATCH_WATCHDOG_INTERVAL_MS = 30_000;
let dispatchWatchdogTimer: ReturnType<typeof setInterval> | null = null;

// Offline-rider sweep (dispatch.sweepOfflineDeliveries, E2E_TEST_PLAN F5):
// a rider that drops off the network mid-delivery leaves the order in
// PICKED_UP/IN_TRANSIT with nobody moving it. The order state is NOT touched
// (a reconnecting rider must find it as it left) — ops gets an escalation and
// a counter instead.
const OFFLINE_RIDER_SWEEP_INTERVAL_MS = 60_000;
let offlineRiderSweepTimer: ReturnType<typeof setInterval> | null = null;

function startDispatchWatchdog() {
  if (dispatchWatchdogTimer) return;
  dispatchWatchdogTimer = backgroundJobs.interval('dispatch', async () => {
    await runWithRedisJobLease(
      redis, logger,
      'faltu:jobs:dispatch-watchdog-lock',
      30,
      'Dispatch watchdog sweep failed',
      async () => {
        try {
          const result = await reconcileStalledAssignments(dispatchDeps);
          if (result.stalled > result.reconciled) logger.warn(result, 'Stalled dispatch assignments remain');
        } catch (err) {
          logger.warn({ err }, 'Dispatch assignment reconciliation failed');
        }
        const reoffered = await reofferStuckOrders(dispatchDeps);
        if (reoffered > 0) logger.warn({ reoffered }, 'Re-offered stuck dispatch orders');
      },
    );
  }, DISPATCH_WATCHDOG_INTERVAL_MS);
}

function startOfflineRiderSweep() {
  if (offlineRiderSweepTimer) return;
  offlineRiderSweepTimer = backgroundJobs.interval('offline-rider', async () => {
    await runWithRedisJobLease(
      redis, logger,
      'faltu:jobs:offline-rider-sweep-lock',
      60,
      'Offline-rider sweep failed',
      async () => {
        const escalated = await sweepOfflineDeliveries(dispatchDeps);
        if (escalated > 0) logger.warn({ escalated }, 'Deliveries escalated: assigned rider offline');
      },
    );
  }, OFFLINE_RIDER_SWEEP_INTERVAL_MS);
}

// Run once on startup
setImmediate(() => {
  void backgroundJobs.run('surge', async () => {
    try {
      const cached = await precomputeZoneSurgeCache({
        ...(await surgeDeps()),
        surgeCacheKv: redisTtlKv,
      });
      if (cached > 0) logger.info({ cached }, 'Initial zone surge cache populated');
    } catch { /* ignore startup failure */ }
  });
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'faltu monolith started');
  startSurgePrecompute();
  startWebhookWorker();
  startRefundOrderOutboxWorker();
  startOrderEventsBusPublisher();
  startAcceptanceSweep();
  startSoftHoldSweep();
  startDispatchWatchdog();
  startOfflineRiderSweep();
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  backgroundJobs.stop();
  logger.info({ signal }, 'Shutdown signal received');
  clearInterval(riderRelayPruneTimer);
  if (surgePrecomputeTimer) clearInterval(surgePrecomputeTimer);

  if (webhookWorkerTimer) clearInterval(webhookWorkerTimer);
  if (refundOrderOutboxTimer) clearInterval(refundOrderOutboxTimer);
  if (orderEventsBusTimer) clearInterval(orderEventsBusTimer);
  if (acceptSweepTimer) clearInterval(acceptSweepTimer);
  if (softHoldSweepTimer) clearInterval(softHoldSweepTimer);
  if (dispatchWatchdogTimer) clearInterval(dispatchWatchdogTimer);
  if (offlineRiderSweepTimer) clearInterval(offlineRiderSweepTimer);
  server.close(() => {
    // Do not disconnect dependencies while a tracked job still owns a
    // transaction or lease. The existing shutdown deadline bounds draining.
    void backgroundJobs.drain()
      .then(() => Promise.all([prisma.$disconnect(), redis.quit()]))
      .then(() => {
        logger.info('Connections closed');
        process.exit(0);
      }, (err: unknown) => {
        logger.error({ err }, 'Graceful shutdown failed');
        process.exit(1);
      });
  });
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});
