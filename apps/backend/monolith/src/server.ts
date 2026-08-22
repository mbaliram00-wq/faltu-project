import compression from 'compression';
import cors from 'cors';
import express from 'express';
import { calculateJwkThumbprint } from 'jose';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import helmet from 'helmet';
import RedisStore from 'rate-limit-redis';
import { Redis } from 'ioredis';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv, getCorsOrigins } from '@faltu/utils/env';
import { logger } from '@faltu/utils/logger';
import { incCounter, observeDuration, renderMetrics, setGauge } from './metrics.js';
import { apiVersionMiddleware } from './versioning.js';
import { ordersListFork } from './versioned-handlers.js';
import { expressAuth, requireAuth, requireRole, requireUnrestricted, signToken, verifyToken } from '@faltu/utils/auth';
import { requireDpop } from '@faltu/utils/dpop';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError, asyncHandler, badRequest, notFound } from '@faltu/utils/error';
import { validateEventBatch } from '@faltu/analytics';
import { activeOrdersByStatus, orderVelocity, slaBreaches } from './ops-dashboard.js';
import { prisma } from '@faltu/db';
import {
  createOrderRoutes,
  createOrder,
  getOrder,
  listOrders,
  transitionOrder,
  requestReturn,
  completeReturn,
  rejectOrder,
  advanceToPaymentConfirmed,
  advanceToRefunded,
  advanceToSettled,
  cancelOrder,
  readStoreRating,
} from '@faltu/modules/order';
import { dietaryRerank, llmRankReorder } from '@faltu/modules/order';
import {
  createPaymentRoutes,
  syncAmountToOrderTotal,
  getPaymentByOrderId,
  markRefunded,
  mockCardFingerprint,
  createRazorpayProvider,
  type RazorpayProvider,
} from '@faltu/modules/payment';
import {
  inventoryRoutes,
  reserveLines,
  promoteLines,
  softReserveLines,
  releaseSoftLines,
  releaseLines,
  consumeLines,
  restockLines,
  listStoreLevels,
} from '@faltu/modules/inventory';
import {
  createNotificationRoutes,
  createChannelProviders,
  deliverChannels,
  filterChannelsFor,
  recordNotification,
  deviceTokenOf,
  getPreference,
} from '@faltu/modules/notification';
import type { OrderServiceDeps } from '@faltu/modules/order';
import { createDispatchRoutes, currentSurgeStatus, zoneSurgeStatus, precomputeZoneSurgeCache, getRiderLocation, createHttpWeatherProvider } from '@faltu/modules/dispatch';
import { latLngToCell, cellToLatLng } from 'h3-js';
import { haversineKm } from '@faltu/utils/geo';
import { createDarkStoreRoutes } from '@faltu/modules/darkstore';
import { createEtaProvider } from '@faltu/modules/eta';
import {
  createComplianceRoutes,
  accrueDelivery,
  getStoreState,
} from '@faltu/modules/compliance';
import { createReturnRoutes } from '@faltu/modules/returns';
import { createPayoutSettlementRoutes } from '@faltu/modules/payout-settlement';
import { createCatalogRoutes } from '@faltu/modules/catalog';
import { PasskeyService, passkeyRoutes } from '@faltu/modules/passkey';
import { SupplierService, supplierRoutes } from '@faltu/modules/supplier';
import { KitchenService, kitchenRoutes } from '@faltu/modules/kitchen';
import { PharmacyService, pharmacyRoutes } from '@faltu/modules/pharmacy';
import { SubscriptionService, subscriptionRoutes } from '@faltu/modules/subscriptions';
import { GourmetService, gourmetRoutes } from '@faltu/modules/gourmet';
import { PrivateLabelService, privateLabelRoutes, salesMixFromItems } from '@faltu/modules/private-labels';
import { RetailMediaService, retailMediaRoutes, defaultProjectedDelivery } from '@faltu/modules/retail-media';
import { BnplService, bnplRoutes } from '@faltu/modules/bnpl';
import { MapMatchService, MatchWindow, WINDOW_MIN_FIXES, mapMatchRoutes } from '@faltu/modules/map-match';
import { ShoppingAssistantGraph, assistantRoutes } from '@faltu/modules/shopping-assistant';
import {
  IMAGE_UUID_RE,
  ImageService,
  diskImageStorage,
  imageRoutes,
  type ImageEncoder,
} from '@faltu/modules/images';
import { pickpathRoutes, AmrFleetService, roboticsRoutes } from '@faltu/modules/pickpath';
import { DrController, drRoutes } from '@faltu/modules/dr';
import { ExperimentationPipeline, experimentsRoutes } from '@faltu/modules/experiments';
import { ScimProvisioning, scimRoutes } from '@faltu/modules/scim';
import {
  createBusProducer,
  createBusConsumer,
  createBusEmitter,
  createAnalyticsEmitter,
  BUS_TOPIC,
  ANALYTICS_TOPIC,
} from '@faltu/modules/event-bus';
import { issueOtp, verifyOtp, OtpError, type OtpKv } from '@faltu/modules/trusted-otp';
import { RiskEngine, evaluateOrderFraud, buildTier3Prompt, parseLlmAdvisory, type Tier3Context, type LlmAdvisoryOutput } from '@faltu/modules/risk-engine';
import type { DeviceEvent, VelocityKv } from '@faltu/modules/risk-engine';
import { AiGateway, OllamaProvider } from '@faltu/ai-gateway';
import { recordAiCall, aiCostSnapshot } from './ai-costs.js';
import { createAiRoutes, a2aPublicBaseUrl } from './ai-routes.js';
import { buildAgentCard } from '@faltu/ai-gateway';
import { SessionManager } from '@faltu/session-manager';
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
  checkServiceability,
  getPromo,
  storeGeoOf,
  resetFlagCache,
  FLAG_INVALIDATE_CHANNEL,
} from '@faltu/modules/config';
import { createWebhookRoutes, enqueueWebhookDelivery, processWebhookDeliveries } from '@faltu/modules/webhooks';
import { createModerationRoutes } from '@faltu/modules/moderation';
import { conflict } from '@faltu/utils/error';
import type { Request, Response, NextFunction } from 'express';
import { policyEnforcer } from './policy.js';
import { attachCookieAuth, csrfGuard, requireCookieAuth, setAuthCookies } from './cookies.js';

const env = getEnv();
const isProd = env.NODE_ENV === 'production';

const app = express();
// ponytail: one-hop trust for real client IP behind Caddy; required for rate-limit fairness
// Trust XFF only when explicitly configured behind a verified reverse proxy
// (audit M2 — `trust proxy 1` on a direct-facing app lets clients spoof XFF
// and bypass per-IP rate limits).
if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
// Event bus (roadmap 126): Kafka mirror for ws:broadcast events when
// KAFKA_BROKER is set (Redpanda in dev compose). Best-effort — Redis
// pub/sub stays the source of truth for the WS gateway.
const busProducer = env.KAFKA_BROKER ? createBusProducer([env.KAFKA_BROKER], 'faltu-monolith') : null;
async function bcast(channel: string, event: string, data: unknown): Promise<void> {
  await redis.publish('ws:broadcast', JSON.stringify({ channel, event, data }));
  if (busProducer) {
    await busProducer.publish(BUS_TOPIC, { channel, event, data });
  }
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
// ponytail: nothing experimental mounts in prod, even if the flag is set by accident
const enablePrototypes = isProd ? false : env.ENABLE_PROTOTYPES;

// Shared Redis KV (cart/config always; prototype modules when enabled)
const redisKv = {
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttlSec?: number) => {
    if (ttlSec) await redis.set(k, v, 'EX', ttlSec);
    else await redis.set(k, v);
  },
  del: async (k: string) => {
    await redis.del(k);
  },
};

// ---- Prototype stack (B2B / AI / DR / passkey) — off unless ENABLE_PROTOTYPES ----
const sessions = enablePrototypes ? new SessionManager(redisKv) : null;
const riskHistoryKv = enablePrototypes
  ? {
      push: async (
        userId: string,
        entry: { deviceId: string; ip: string; at: string; lat?: number; lng?: number },
      ) => {
        const key = `faltu:risk:hist:${userId}`;
        const raw = await redis.get(key);
        const list: unknown[] = raw ? ((JSON.parse(raw) as unknown[]) ?? []) : [];
        list.push(entry);
        await redis.set(key, JSON.stringify(list.slice(-20)), 'EX', 90 * 86_400);
      },
      recent: async (userId: string, limit = 10) => {
        const raw = await redis.get(`faltu:risk:hist:${userId}`);
        const list = raw
          ? ((JSON.parse(raw) as {
              deviceId: string;
              ip: string;
              at: string;
              lat?: number;
              lng?: number;
            }[]) ?? [])
          : [];
        return list.slice(-limit);
      },
    }
  : null;
const badIps = new Set(
  env.RISK_BAD_IPS
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);
const riskEngine = enablePrototypes && riskHistoryKv ? new RiskEngine(riskHistoryKv, {
  knownBad: async (ip) => badIps.has(ip.toLowerCase()),
}) : null;
/** OTP step-up store (Adaptive Risk): hashed codes, 10-min TTL, 5 attempts. */
const otpKv: OtpKv = {
  get: async (k) => {
    const v = await redis.get(k);
    return v;
  },
  set: async (k, v, opts) => {
    await redis.set(k, v, 'EX', opts?.ttlSec ?? 600);
  },
  del: async (k) => {
    await redis.del(k);
  },
};
const subscriptionService = enablePrototypes ? new SubscriptionService(redisKv) : null;
const gourmetService = enablePrototypes ? new GourmetService(redisKv) : null;
const privateLabelService = enablePrototypes ? new PrivateLabelService(redisKv) : null;
const retailMediaService = enablePrototypes ? new RetailMediaService(redisKv) : null;
const bnplService = enablePrototypes ? new BnplService(redisKv) : null;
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
const drController = enablePrototypes
  ? new DrController(redisKv, {
      probePrimary: async () => redis.status === 'ready' && (await redis.ping()) === 'PONG',
      fencePrimary: async () => true,
      promoteSecondary: async () => undefined,
      replay: async (from, _limit) => ({ offset: from ?? 'e0', replayed: 0 }),
    })
  : null;
const supplierService = enablePrototypes ? new SupplierService(redisKv) : null;
const kitchenService = enablePrototypes
  ? new KitchenService(redisKv, {
      // Kitchen hours are local to the kitchen's city (multi-city config);
      // unknown slug → null → UTC wall-clock fallback inside the module.
      cityTimezone: async (slug: string) => {
        try {
          return (await getCity(slug)).timezone;
        } catch (err) {
          logger.warn({ err, city: slug }, 'kitchen city timezone resolve failed; UTC fallback');
          return null;
        }
      },
    })
  : null;
const pharmacyService = enablePrototypes ? new PharmacyService(redisKv) : null;
const passkeyService = enablePrototypes
  ? new PasskeyService(redisKv, {
      rpId: process.env['RP_ID'] ?? 'localhost',
      rpName: process.env['RP_NAME'] ?? 'Faltu',
      origin: process.env['ORIGIN'] ?? 'http://localhost:3000',
      requireResidentKey: true,
    })
  : null;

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
// Capture raw body for Razorpay-style HMAC webhook verification.
// 7mb: image uploads are base64 JSON (5MB binary ≈ 6.7MB on the wire).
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
  const id =
    (req.headers['x-correlation-id'] as string) ??
    (req.headers['x-request-id'] as string) ??
    crypto.randomUUID();
  req.headers['x-correlation-id'] = id;
  req.headers['x-request-id'] = id;
  res.setHeader('X-Correlation-ID', id);
  next();
});

// Header API versioning (API_VERSIONING.md): Accept-Version negotiation,
// Faltu-Version* response headers, 410 for sunset versions.
app.use(apiVersionMiddleware());

/** TTL counter KV for fraud velocity windows (Redis). */
function velocityKv(redis: Redis): VelocityKv {
  return {
    get: (k) => redis.get(k),
    set: async (k, v, ttl) => {
      await redis.set(k, v, 'EX', ttl);
    },
  };
}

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
    const key = `faltu:fraud:cards:${fp}`;
    const raw = await redis.get(key);
    const cutoff = Date.now() - CARD_WINDOW_SEC * 1000;
    const uses: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    uses.push(new Date().toISOString());
    // ponytail: JSON read-modify-write — same race ceiling as deviceEventsFor
    const recent = uses.filter((ts) => Date.parse(ts) >= cutoff).slice(-CARD_WINDOW_MAX_USES);
    await redis.set(key, JSON.stringify(recent), 'EX', CARD_WINDOW_SEC);
    if (recent.length > 3) {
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
    const key = `faltu:fraud:events:${o.deviceId}`;
    const raw = await redis.get(key);
    const events: DeviceEvent[] = raw ? (JSON.parse(raw) as DeviceEvent[]) : [];
    events.push({ deviceId: o.deviceId, address: o.deliveryAddress, at: new Date().toISOString() });
    // ponytail: JSON string read-modify-write — same race ceiling as velocityKv windows
    const capped = events.slice(-FRAUD_EVENT_WINDOW_MAX);
    await redis.set(key, JSON.stringify(capped), 'EX', FRAUD_EVENT_WINDOW_SEC);
    return capped;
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
        const gateway = new AiGateway({
          providers: [new OllamaProvider('ollama')],
          budgetPaisa: { 'fraud-advisory': 5_000 }, // 5₹ per run ceiling
          onCall: recordAiCall,
        });
        const res = await gateway.generate({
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
    const route = req.route?.path ?? req.path;
    const labels = { route, method: req.method, status: String(res.statusCode) };
    incCounter('http_requests_total', labels);
    observeDuration('http_request_duration_seconds', { route, method: req.method }, durationMs / 1000);
    logger.info({
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: durationMs,
      requestId: req.headers['x-request-id'],
    });
  });
  next();
});

app.use(expressAuth);
// ADR-024: cookie-authed requests attach the same req.user as bearer; CSRF
// double-submit guards mutating cookie-authed calls (bearer skips).
app.use(attachCookieAuth);
app.use(csrfGuard);

const limiter = rateLimit({
  windowMs: 60_000,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  store:
    redis.status === 'ready'
      ? new RedisStore({
          sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<number | string>,
        })
      : undefined,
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
    store:
      redis.status === 'ready'
        ? new RedisStore({
            sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<number | string>,
          })
        : undefined,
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

// Rate limiters per endpoint group (RATE_LIMITING.md target)
const authLimiter = makeLimiter(10, 60_000, ipKey);              // 10 req/min per IP
const ordersPostLimiter = makeLimiter(30, 60_000, userIdKey);     // 30 req/min per user
const cartLimiter = makeLimiter(100, 60_000, userIdKey);          // 100 req/min per user
const locationIngestLimiter = makeLimiter(60, 60_000, riderIdKey); // 60 req/min per rider
const adminLimiter = makeLimiter(30, 60_000, adminKey);           // 30 req/min per admin
const webhookLimiter = makeLimiter(100, 60_000, () => 'webhook'); // 100 req/min across all webhook providers (static key — the x-webhook-provider header is client-spoofable; audit H2)
const publicLimiter = makeLimiter(60, 60_000, ipKey);             // 60 req/min per IP
const catalogLimiter = makeLimiter(200, 60_000, userIdKey);       // 200 req/min per user

const STUCK_ORDER_STATUSES: string[] = [
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'FAILED_DELIVERY',
];
const STUCK_ORDER_MS = 45 * 60 * 1000;
// Return requests awaiting ops action (PENDING) older than 2h.
const STUCK_RETURN_MS = 2 * 60 * 60 * 1000;

app.get('/metrics', async (_req: Request, res: Response) => {
  try {
    // Scrape-time gauges: orders stuck in an active status for > 45 min.
    const stuck = await prisma.order.groupBy({
      by: ['status'],
      where: { status: { in: STUCK_ORDER_STATUSES }, updatedAt: { lt: new Date(Date.now() - STUCK_ORDER_MS) } },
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
  checks['prototypes'] = enablePrototypes ? 'on' : 'off';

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
import { CATEGORY_COLORS, categoryColor, placeholderSvg, placeholderEtag } from './placeholder-image.js';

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
    storage: diskImageStorage(process.env['UPLOAD_DIR'] ?? './uploads'),
    baseUrl: process.env['CDN_URL'] ?? 'https://cdn.faltu.app',
    encoder: loadWebpEncoder(),
    placeholder: async (productId) => {
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, category: true },
      });
      if (!product) return undefined;
      return {
        svg: placeholderSvg(product.name, product.category),
        etag: placeholderEtag(product.id, product.name, product.category),
      };
    },
  }),
);

/** Shared Redis for city config + feature flags (`faltu:city:*`, `faltu:flags`). */
const configKv = {
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string) => {
    await redis.set(k, v);
  },
};

/** Store coverage GeoHash index KV (SERVICEABILITY.md) — Redis HASH buckets. */
const storeGeoKv = {
  hgetall: (k: string) => redis.hgetall(k),
  hset: async (k: string, f: string, v: string) => {
    await redis.hset(k, f, v);
  },
  hdel: async (k: string, f: string) => {
    await redis.hdel(k, f);
  },
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttl: number) => {
    await redis.set(k, v, 'EX', ttl);
  },
  expire: async (k: string, ttl: number) => {
    await redis.expire(k, ttl);
  },
};

/** Stage 17 lite: order ratings (`faltu:order:rating:{orderId}`). Stage 37: del. */
const ratingKv = {
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttl: number) => {
    await redis.set(k, v, 'EX', ttl);
  },
  del: async (k: string) => {
    await redis.del(k);
  },
};

/** Stage 5 lite — kill switches via GET /config/flags overlay. */
const isFeatureEnabled = (key: string) => isFlagEnabled(key, { kv: configKv });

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

const channelProviders = createChannelProviders(process.env, {
  getDeviceToken: async (userId: string) => {
    const row = await deviceTokenOf(userId);
    return row?.token ?? process.env['PUSH_DEVICE_TOKEN'] ?? null;
  },
});

/** NOTIFICATIONS.md §4: per-user channel toggles + quiet hours. */
async function providersFor(userId: string) {
  const prefs = await getPreference(userId);
  return filterChannelsFor(channelProviders, prefs);
}

const orderStock: OrderServiceDeps = {
  // SOFT hold at checkout: promote the cart's hold first; fall back to a
  // fresh AVAILABLE reserve when the line was never cart-held (AI reorder…).
  reserveLines: async (storeId: string, lines: { productId: string; quantity: number }[]) => {
    const promoted = await promoteLines(storeId, lines);
    if (promoted) return true;
    return reserveLines(storeId, lines);
  },
  releaseLines,
  consumeLines,
  restockLines,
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
          const gateway = new AiGateway({
            providers: [new OllamaProvider('ollama')],
            budgetPaisa: { 'subst-rerank': 2_000 },
            onCall: recordAiCall,
          });
          const res = await gateway.generate({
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
      velocityKv: velocityKv(redis),
      llmReasoner: fraudLlmReasoner,
      deviceEvents: await deviceEventsFor(redis, o),
      busEvents,
    });
  },
  /**
   * B.5 — Autonomous CX agent (ai-integration-plan.md B.5): local Ollama when
   * LLM_ENABLED=1 refines the rules-first canned reply, else rules stand.
   */
  cxLlm:
    env.LLM_ENABLED === '1'
      ? async (query: string, context: string) => {
          const gateway = new AiGateway({
            providers: [new OllamaProvider('ollama')],
            budgetPaisa: { 'cx-reply': 3_000 },
            onCall: recordAiCall,
          });
          const res = await gateway.generate({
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
      const hit = cities.find((c) => c.defaultStoreId === storeId);
      if (hit) return hit.slaMinutes;
      const ggn = cities.find((c) => c.slug === 'gurgaon');
      return ggn?.slaMinutes ?? 10;
    } catch {
      return 10;
    }
  },
  onOrderTotalIncreased: async (orderId: string, totalPaisa: number) => {
    const p = await syncAmountToOrderTotal(orderId, totalPaisa);
    return p ? { amountPaisa: p.amountPaisa } : null;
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
  onOrderCancelled: async (orderId: string, actorId: string) => {
    const pay = await getPaymentByOrderId(orderId);
    if (!pay) return null;
    if (pay.status !== 'CONFIRMED' && pay.status !== 'REFUNDED') return null;
    const updated = await markRefunded(pay.id, actorId, {
      onRefunded: async (oid, aid) => {
        await advanceToRefunded(oid, aid, orderStock);
      },
    });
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
      amountPaisa: updated.amountPaisa,
    };
  },
  onSubstituted: async (order, swap) => {
    incCounter('orders_substituted_total', {});
    analyticsEvent('order:substituted', { orderId: order.id, fromProductId: swap.fromProductId, toProductId: swap.toProductId, deltaPaisa: swap.deltaPaisa });
    try {
      const notif = await recordNotification(
        {
          userId: order.buyerId,
          type: 'ORDER_STATUS',
          title: 'Item substituted',
          body: `${swap.quantity}× item replaced (${swap.deltaPaisa >= 0 ? '+' : ''}${swap.deltaPaisa}p)`,
          data: { orderId: order.id, fromProductId: swap.fromProductId, toProductId: swap.toProductId },
        },
        { busEvents },
      );
        await deliverChannels(
        {
          userId: order.buyerId,
          title: 'Item substituted',
          body: notif.body,
          data: { orderId: order.id },
        },
        await providersFor(order.buyerId),
        {
          key: notif.id,
          kv: {
            setNx: async (k: string, v: string, ttl: number) =>
              (await redis.set(k, v, 'EX', ttl, 'NX')) === 'OK',
          },
        },
      );
      try {
        const wsStart = Date.now();
        await bcast(`user:${order.buyerId}`, 'order.substituted', {
          orderId: order.id,
          fromProductId: swap.fromProductId,
          toProductId: swap.toProductId,
          deltaPaisa: swap.deltaPaisa,
          notificationId: notif.id,
        });
        await bcast('ops:orders', 'order.substituted', { orderId: order.id });
        observeDuration('ws_broadcast_duration_seconds', { event: 'order.substituted' }, (Date.now() - wsStart) / 1000);
      } catch {
        // Redis down: durable inbox still recorded
      }
    } catch {
      // substitution already committed — notification is best-effort
    }
  },
  onStatusChange: async (
    order: { id: string; buyerId: string; storeId: string; status: string },
    fromStatus: string,
  ) => {
    if (fromStatus === 'PENDING_PAYMENT' && order.status === 'PAYMENT_CONFIRMED') {
      analyticsEvent('order:placed', { orderId: order.id, storeId: order.storeId });
    }
    if (order.status === 'DELIVERED') {
      analyticsEvent('order:delivered', { orderId: order.id, storeId: order.storeId });
    }
    try {
      const notif = await recordNotification(
        {
          userId: order.buyerId,
          type: 'ORDER_STATUS',
          title: `Order ${order.status}`,
          body: `Status ${fromStatus} → ${order.status}`,
          data: { orderId: order.id, from: fromStatus, to: order.status },
        },
        { busEvents },
      );
      await deliverChannels(
        {
          userId: order.buyerId,
          title: `Order ${order.status}`,
          body: notif.body,
          data: { orderId: order.id },
        },
        await providersFor(order.buyerId),
        {
          key: notif.id,
          kv: {
            setNx: async (k: string, v: string, ttl: number) =>
              (await redis.set(k, v, 'EX', ttl, 'NX')) === 'OK',
          },
        },
      );
      try {
        const wsStart = Date.now();
        await bcast(`user:${order.buyerId}`, 'order.status', {
          orderId: order.id,
          from: fromStatus,
          to: order.status,
          notificationId: notif.id,
        });
        // Ops consoles (admin/manager/support/picker/kitchen) refresh on the
        // shared ops channel — role-gated at the ws-gateway subscribe.
        await bcast('ops:orders', 'order.status', { orderId: order.id, from: fromStatus, to: order.status });
        observeDuration('ws_broadcast_duration_seconds', { event: 'order.status' }, (Date.now() - wsStart) / 1000);
      } catch {
        // Redis down: durable inbox still recorded
      }
      // Compliance: welfare fee accrual per delivered ride (Karnataka act).
      // Idempotent per orderId — a duplicate DELIVERED event cannot double-accrue.
      if (order.status === 'DELIVERED') {
        incCounter('orders_delivered_total', {});
        try {
          const full = await prisma.dispatchAssignment.findUnique({
            where: { orderId: order.id },
          });
          const riderId = full?.riderId;
          if (riderId) {
            const loc = await getRiderLocation(riderId, {
              locationKv: {
                get: (k) => redis.get(k),
                set: async (k, v, ttl) => {
                  await redis.set(k, v, 'EX', ttl);
                },
              },
            });
            const state = await getStoreState(order.storeId);
            await accrueDelivery({
              orderId: order.id,
              riderId,
              state,
              vehicleType: loc?.vehicleType,
            });
            incCounter('welfare_accruals_total', { state });
          }
        } catch (err) {
          logger.warn({ err, orderId: order.id }, 'Compliance accrual failed');
        }
      }
      // Outbound partner webhooks: signed POST via the durable outbox — the
      // worker retries with exponential backoff and auto-disables after 5
      // consecutive failures. Best-effort — never blocks the transition.
      try {
        const webhooks = await prisma.partnerWebhook.findMany({
          where: { storeId: order.storeId, enabled: true },
        });
        const payload = {
          event: 'order.status.changed',
          orderId: order.id,
          storeId: order.storeId,
          from: fromStatus,
          to: order.status,
          timestamp: new Date().toISOString(),
        };
        for (const wh of webhooks) {
          void enqueueWebhookDelivery({ prisma }, wh, payload).catch((err) => {
            logger.warn({ err, webhookId: wh.id }, 'Webhook enqueue failed');
          });
        }
      } catch (err) {
        logger.warn({ err, orderId: order.id }, 'Partner webhook dispatch failed');
      }
    } catch {
      // notification write must not roll back order transition
    }
  },
};

const actor = (req: Request) => {
  const u = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  return u ? { role: u.role, sub: u.sub } : null;
};
const ALLOW_ROLES: Record<string, true> = Object.fromEntries(
  ['buyer', 'rider', 'picker', 'store', 'ops', 'manager', 'admin', 'supplier', 'kitchen', 'pharmacy', 'pharmacist', 'finance', 'support'].map((r) => [r, true]),
);

if (
  enablePrototypes &&
  supplierService &&
  kitchenService &&
  pharmacyService &&
  subscriptionService &&
  gourmetService &&
  privateLabelService &&
  retailMediaService &&
  bnplService &&
  drController &&
  passkeyService &&
  riskEngine &&
  sessions &&
  riskHistoryKv
) {
  app.use('/supplier', supplierRoutes({ service: supplierService, allowRoles: ALLOW_ROLES, actor }));
  app.use('/kitchen', kitchenRoutes({ service: kitchenService, actor }));
  app.use('/pharmacy', pharmacyRoutes({ service: pharmacyService, actor }));
  app.use('/subscriptions', subscriptionRoutes({ service: subscriptionService, actor }));
  app.use(
    '/gourmet',
    gourmetRoutes({
      service: gourmetService,
      catalogForSection: async () => {
        const products = await prisma.product.findMany({
          take: 100,
          select: { id: true, name: true, pricePaisa: true, category: true },
        });
        return products.map((p) => ({
          id: p.id,
          name: p.name,
          pricePaisa: p.pricePaisa,
          category: p.category,
        }));
      },
    }),
  );
  app.use(
    '/private-labels',
    privateLabelRoutes({
      service: privateLabelService,
      actor,
      // Live sales mix: delivered order lines over 30d, brand flag from the
      // PL overlay KV. Prototype-scale single query; split per-store or
      // precompute if the report grows a dashboard.
      provideSales: async () => {
        const since = new Date(Date.now() - 30 * 86_400_000);
        const items = await prisma.orderItem.findMany({
          where: { order: { status: 'DELIVERED', createdAt: { gte: since } } },
          select: {
            productId: true,
            quantity: true,
            unitPricePaisa: true,
            product: { select: { category: true } },
          },
        });
        const ids = [...new Set(items.map((i) => i.productId))];
        const overlays = await Promise.all(ids.map((id) => privateLabelService.getOverlay(id)));
        const plSet = new Set<string>();
        ids.forEach((id, i) => {
          if (overlays[i]) plSet.add(id);
        });
        return salesMixFromItems(
          items.map((i) => ({
            productId: i.productId,
            category: i.product?.category ?? null,
            quantity: i.quantity,
            unitPricePaisa: i.unitPricePaisa,
          })),
          (productId) => plSet.has(productId),
        );
      },
    }),
  );
  app.use(
    '/retail-media',
    retailMediaRoutes({
      service: retailMediaService,
      actor,
      projectedDelivery: defaultProjectedDelivery,
    }),
  );
  app.use(
    '/assistant',
    assistantRoutes({
      graph: new ShoppingAssistantGraph({
        retrieveCandidates: async (query) => {
          const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
          const rows = await prisma.product.findMany({
            take: 50,
            where: tokens.length > 0 ? { OR: tokens.map((t) => ({ name: { contains: t, mode: 'insensitive' as const } })) } : {},
          });
          return rows.map((p) => ({
            id: p.id,
            name: p.name,
            pricePaisa: p.pricePaisa,
            category: p.category,
            available: 5,
          }));
        },
      }),
      searchProducts: async (query) => {
        const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        const rows = await prisma.product.findMany({
          take: 50,
          where: tokens.length > 0 ? { OR: tokens.map((t) => ({ name: { contains: t, mode: 'insensitive' as const } })) } : {},
        });
        return rows.map((p) => ({
          id: p.id,
          name: p.name,
          pricePaisa: p.pricePaisa,
          category: p.category,
          available: 5,
        }));
      },
    }),
  );
  if (process.env.SCIM_TOKEN) {
    app.use(
      '/scim/v2',
      scimRoutes({
        provisioning: new ScimProvisioning(redisKv, {
          onProvisioned: async (record) => {
            const email =
              record.emails.find((e) => e.primary)?.value ?? record.emails[0]?.value ?? null;
            const existing = email ? await prisma.user.findFirst({ where: { email } }) : null;
            const user =
              existing ?? (await prisma.user.create({ data: { email, role: 'buyer' } }));
            return { userId: user.id };
          },
        }),
        token: process.env.SCIM_TOKEN,
      }),
    );
  }
  app.use(
    '/pickpath',
    pickpathRoutes({
      layout: {
        zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
      },
      ordersForBatch: async () => [],
    }),
  );
  app.use('/robotics', roboticsRoutes({ service: new AmrFleetService(redisKv), actor }));
  app.use(
    '/map-match',
    mapMatchRoutes({
      service: mapMatchService,
      valhallaUrl: process.env['VALHALLA_URL'],
      brokerConfigured: Boolean(env.KAFKA_BROKER),
      actor,
    }),
  );
  app.use(
    '/bnpl',
    bnplRoutes({
      service: bnplService,
      actor,
      accountAgeDays: async (userId: string) => {
        const u = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
        if (!u) return 0;
        return Math.floor((Date.now() - u.createdAt.getTime()) / (24 * 3600 * 1000));
      },
    }),
  );
  app.use('/dr', drRoutes({ controller: drController }));
  app.use(
    '/darkstore',
    createDarkStoreRoutes({
      zones: async () => {
        const cells = await darkStoreDemandByCell();
        return [...cells.entries()].map(([cell, d]) => ({ cell, demand: d.orders }));
      },
      zoneDemand: async (cell) => (await darkStoreDemandByCell()).get(cell) ?? null,
      // ponytail: population density / purchasing power / competitor density
      // provider is the injectable seam — neutral defaults until a geo
      // demographics source (e.g. census tiles, competitor census) is wired.
      meta: async () => ({}),
    }),
  );
  app.use(
    '/ai',
    createAiRoutes({ requireAdmin: false }),
  );
  // A2A discovery: the spec serves the card at root well-known (prototype-gated
  // like the /ai/a2a endpoint it points at).
  app.get(
    '/.well-known/agent.json',
    (_req: Request, res: Response) => {
      res.json(buildAgentCard({ url: `${a2aPublicBaseUrl()}/ai/a2a` }));
    },
  );
  app.use(
    '/experiments',
    experimentsRoutes({
      pipeline: new ExperimentationPipeline({
        // ponytail: ops wires real metric series; flat = no signal
        getSeries: async (_metric) => [0],
      }),
    }),
  );
  app.use(
    '/auth/passkey',
    passkeyRoutes({
      service: passkeyService,
      issueToken: async (input: { userId: string; credentialId: string; ip: string; res: Response }) => {
        const { userId, credentialId, ip, res } = input;
        const verdict = await riskEngine.evaluate({
          userId,
          deviceId: credentialId,
          ip,
          at: new Date().toISOString(),
        });
        if (verdict.action === 'block-kill') {
          incCounter('risk_blocks_total', { level: verdict.level });
          logger.warn({ userId, reasons: verdict.reasons }, 'risk engine: login blocked');
          throw new AppError(403, 'RISK_BLOCKED', 'Login blocked by risk engine');
        }
        if (await sessions.isLocked(userId)) {
          throw new AppError(403, 'ACCOUNT_LOCKED', 'Account locked; use a recovery code');
        }
        if (verdict.action === 'step-up') {
          incCounter('risk_otp_issued_total', { level: verdict.level });
          logger.warn({ userId, reasons: verdict.reasons }, 'risk engine: OTP step-up required');
          await issueOtp(otpKv, { userId, purpose: 'login-step-up' }, async (code) => {
            // ponytail: ops wires SMS/WhatsApp gateway; code logged for dev
            logger.info({ userId }, `step-up OTP for ${userId}: ${code}`);
          });
          return { token: null, stepUpRequired: true };
        }
        const restricted = verdict.action === 'block-flag';
        if (restricted) {
          incCounter('risk_restricted_total', { level: verdict.level });
          logger.warn({ userId, reasons: verdict.reasons }, 'risk engine: session restricted');
        }
        await sessions.create({
          userId,
          role: 'buyer',
          deviceType: 'web',
          deviceId: credentialId,
        });
        const token = await signToken({ sub: userId, role: 'buyer', ...(restricted ? { restricted: true } : {}) });
        setAuthCookies(res, token);
        return {
          token,
          stepUpRequired: false,
        };
      },
    }),
  );
  app.post(
    '/auth/step-up/verify',
    authLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const { userId, code } = req.body as { userId?: string; code?: string };
      if (!userId || !code) {
        throw new AppError(400, 'BAD_REQUEST', 'userId and code required');
      }
      try {
        await verifyOtp(otpKv, { userId, purpose: 'login-step-up', code });
      } catch (e) {
        if (e instanceof OtpError) {
          throw new AppError(401, e.code, e.message);
        }
        throw e;
      }
      await sessions.create({
        userId,
        role: 'buyer',
        deviceType: 'web',
        deviceId: 'step-up',
      });
      const token = await signToken({ sub: userId, role: 'buyer' });
      setAuthCookies(res, token);
      res.json({ token });
    }),
  );
  app.get(
    '/auth/sessions',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await sessions.listActive(user.sub));
    }),
  );
  app.delete(
    '/auth/sessions/:id',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const sessionId = req.params['id'] as string;
      const ok = await sessions.terminate(sessionId);
      res.status(ok ? 204 : 404).end();
    }),
  );
  app.get(
    '/auth/history',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await riskHistoryKv.recent(user.sub, 20));
    }),
  );
  app.get(
    '/auth/passkey/credentials',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const creds = await passkeyService.listCredentials(user.sub);
      res.json(
        creds.map((c) => ({
          credentialId: c.credentialId,
          userId: c.userId,
          counter: c.counter,
          createdAt: c.createdAt,
        })),
      );
    }),
  );  app.delete(
    '/auth/passkey/credentials/:id',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const credentialId = req.params['id'] as string;
      const ok = await passkeyService.deleteCredential(credentialId);
      res.status(ok ? 204 : 404).end();
    }),
  );
  /** ADR-025: bind a client DPoP key to the access token (cnf.jkt). */
  app.post(
    '/auth/dpop/bind',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as { publicKey?: Record<string, unknown> };
      if (!body.publicKey || typeof body.publicKey !== 'object') {
        throw badRequest('publicKey (RFC 7517 JWK) required');
      }
      const jkt = await calculateJwkThumbprint(body.publicKey as JsonWebKey);
      const token = await signToken(user, { cnf: { jkt } });
      res.json({ token, cnf: { jkt } });
    }),
  );
  /** Security Center: recovery codes (one-time, shown once) + emergency lock. */
  app.post(
    '/auth/recovery-codes',
    requireAuth,
    requireUnrestricted,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json({ codes: await sessions.generateRecoveryCodes(user.sub) });
    }),
  );
  app.post(
    '/auth/recovery/use',
    asyncHandler(async (req: Request, res: Response) => {
      const code = ((req.body ?? {}) as { code?: string }).code;
      if (!code) throw badRequest('code required');
      const userId = await sessions.redeemRecoveryCode(code);
      if (!userId) throw badRequest('invalid recovery code', { code: 'BAD_RECOVERY_CODE' });
      await sessions.unlock(userId);
      await sessions.create({ userId, role: 'buyer', deviceType: 'web', deviceId: 'recovery' });
      const token = await signToken({ sub: userId, role: 'buyer' });
      setAuthCookies(res, token);
      res.json({ token });
    }),
  );
  app.post(
    '/auth/lock',
    requireAuth,
    requireUnrestricted,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const revoked = await sessions.lock(user.sub);
      res.json({ revoked });
    }),
  );
  app.get(
    '/auth/passkeys',
    requireAuth,
    requireUnrestricted,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json({ passkeys: await passkeyService.listCredentials(user.sub) });
    }),
  );
  app.delete(
    '/auth/passkeys/:credentialId',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const { credentialId } = req.params as { credentialId: string };
      const ok = await passkeyService.deleteCredential(credentialId);
      if (!ok) throw notFound('passkey credential');
      res.status(204).end();
    }),
  );
  app.get(
    '/auth/login-history',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json({ history: await riskHistoryKv.recent(user.sub, 20) });
    }),
  );
}

// Versioned handler fork for GET /orders (2026-08-01 meta shape); legacy
// versions fall through to the module router below (API_VERSIONING.md).
// requireAuth: the fork itself never re-checks the caller (C1 audit fix —
// anonymous requests resolved buyerId=null → repository listed ALL orders).
app.get('/orders', requireAuth, ordersListFork);

app.use('/orders', ordersPostLimiter, createOrderRoutes({
  ...orderStock,
  enforce: (u) => policyEnforcer({ role: u.role, sub: u.sub }),
  // Order-create idempotency (architecture §9.2): Idempotency-Key → orderId, 24h TTL.
  idempotencyKv: {
    get: (key: string) => redis.get(`faltu:idem:orders:${key}`),
    setNx: async (key: string, orderId: string, ttlSec: number) =>
      (await redis.set(`faltu:idem:orders:${key}`, orderId, 'EX', ttlSec, 'NX')) === 'OK',
    set: (key: string, orderId: string, ttlSec: number) =>
      redis.set(`faltu:idem:orders:${key}`, orderId, 'EX', ttlSec).then(() => undefined),
  },
}));
let razorpayProvider: RazorpayProvider | undefined;
if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
  razorpayProvider = createRazorpayProvider({
    keyId: env.RAZORPAY_KEY_ID,
    keySecret: env.RAZORPAY_KEY_SECRET,
    apiBase: env.RAZORPAY_API_BASE ?? 'https://api.razorpay.com/v1',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? env.PAYMENT_WEBHOOK_SECRET,
  });
  logger.info('Razorpay provider initialized');
} else {
  logger.info('Razorpay not configured — using mock PSP (dev only)');
}

app.use(
  '/payments',
  (req, res, next) => (req.path === '/webhook' ? webhookLimiter(req, res, next) : next()),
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
        if (await isFeatureEnabled('dpop_required')) {
          requireDpop({
            proofKeyToJkt: async (token) => {
              const payload = await verifyToken(token);
              return payload?.cnf?.jkt ?? null;
            },
            seenJti: async (jti) => (await redis.get(`faltu:dpop:jti:${jti}`)) !== null,
            rememberJti: async (jti) => {
              await redis.set(`faltu:dpop:jti:${jti}`, '1', 'EX', 60, 'NX');
            },
          })(req, res, next);
        } else {
          next();
        }
      })();
      return;
    }
    next();
  },
  createPaymentRoutes({
    webhookSecret: env.PAYMENT_WEBHOOK_SECRET,
    razorpay: razorpayProvider,
    // Mock PSP fingerprint seam (FRAUD_DETECTION.md card velocity): real PSPs
    // return their own network token — swap this dep when one is configured.
    cardFingerprint: mockCardFingerprint,
    onCardUse: (fp, orderId) => recordCardUse(fp, orderId),
    // Audit C2: with a real PSP configured, payments are confirmed only via
    // the HMAC-verified webhook — client-side POST /payments/:id/confirm
    // would be free goods (no PSP order is ever created in the mock flow).
    disableClientConfirm: !!razorpayProvider,
    getOrder: async (orderId) => {
      const o = await getOrder(orderId);
      if (!o) return null;
      return { id: o.id, buyerId: o.buyerId, totalPaisa: o.totalPaisa, status: o.status };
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
      await cancelOrder(orderId, actorId, orderStock, { reason: 'Payment failed', code: 'OTHER' });
    },
  }),
);
app.use('/inventory', catalogLimiter, inventoryRoutes);
app.use('/notifications', createNotificationRoutes());
app.use('/compliance', createComplianceRoutes());
app.use('/payouts', adminLimiter, createPayoutSettlementRoutes({
  razorpayProvider,
}));
/** Account registration (passkey enrollment starts from here). */
app.post(
  '/auth/register',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { email, phone } = req.body as { email?: string; phone?: string };
    if (!email && !phone) {
      throw new AppError(400, 'BAD_REQUEST', 'email or phone required');
    }
    const existing = email
      ? await prisma.user.findFirst({ where: { email } })
      : await prisma.user.findFirst({ where: { phone } });
    if (existing) {
      throw new AppError(409, 'ALREADY_REGISTERED', 'Account exists');
    }
    const user = await prisma.user.create({
      data: { email: email ?? null, phone: phone ?? null, role: 'buyer' },
    });
    res.status(201).json({ userId: user.id, email: user.email, phone: user.phone });
  }),
);

/**
 * Dev/local JWT mint without CLI. Dead in production; elsewhere dead unless
 * AUTH_DEV_LOGIN=1 (explicit opt-in — audit H1: NODE_ENV defaulted to
 * development, so any unconfigured deploy could mint admin tokens).
 * Body: { userId, role?, storeId? } — userId must exist in User table (or seed UUID).
 */
app.post(
  '/auth/dev-login',
  authLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    if (env.NODE_ENV === 'production' || env.AUTH_DEV_LOGIN !== '1') {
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
    const role = (body.role?.trim() || user.role || 'buyer').slice(0, 32);
    if (!ALLOW_ROLES[role]) {
      throw new AppError(400, 'BAD_REQUEST', `role must be one of: ${Object.keys(ALLOW_ROLES).join(', ')}`);
    }
    const storeId = body.storeId?.trim() || undefined;
    const token = await signToken({ sub: user.id, role, storeId });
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
  }),
);
// Seed riders — least-load (+ distance when locations known) auto-assign
const DISPATCH_RIDER_POOL = [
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
const surgeTimeZone = async (): Promise<string | undefined> => {
  try {
    return (await getCity(SURGE_ANCHOR_CITY)).timezone;
  } catch (err) {
    logger.warn({ err, city: SURGE_ANCHOR_CITY }, 'city timezone resolve failed; server-local hour fallback');
    return undefined;
  }
};

// One surge deps assembly shared by every surge call site (seam, zone
// fallback, precompute writers, ops metrics) — stops the blocks drifting.
const surgeDeps = async () => ({
  riderPool: DISPATCH_RIDER_POOL,
  timeZone: await surgeTimeZone(),
  weatherAt: surgeWeatherAt,
  locationKv: { get: (k: string) => redis.get(k), set: async () => {} },
  getStoreLocation: async (storeId: string) => {
    try {
      const g = await storeGeoOf(storeId, { prisma });
      return g ? { lat: g.lat, lng: g.lng } : null;
    } catch {
      return null;
    }
  },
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
app.use(
  '/dispatch',
  (req, res, next) => {
    if (req.path.startsWith('/location')) {
      return locationIngestLimiter(req, res, next);
    }
    next();
  },
  createDispatchRoutes({
    defaultRiderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    riderPool: DISPATCH_RIDER_POOL,
    // Weather feed for the ops surge status/zones routes (fail-open; see
    // surgeWeatherAt above). Nested seams below pass it per-call.
    weatherAt: surgeWeatherAt,
    // Stage A4.4: high-priority push to the rider on a fresh assignment —
    // durable inbox + FCM/WS fan-out (same pattern as buyer status events).
    notifyRiderOnAssign: async (riderId: string, orderId: string) => {
      try {
        const notif = await recordNotification(
          {
            userId: riderId,
            type: 'DISPATCH',
            title: 'New delivery assigned',
            body: `Pick up order ${orderId.slice(0, 8)}`,
            data: { orderId },
          },
          { busEvents },
        );
        await deliverChannels(
          { userId: riderId, title: notif.title, body: notif.body, data: { orderId }, priority: 'high' },
          await providersFor(riderId),
          {
            key: notif.id,
            kv: {
              setNx: async (k: string, v: string, ttl: number) =>
                (await redis.set(k, v, 'EX', ttl, 'NX')) === 'OK',
            },
          },
        );
        await bcast(`user:${riderId}`, 'dispatch.assigned', {
          orderId,
          notificationId: notif.id,
        });
      } catch (err) {
        // Push must never fail the assignment (the ledger is already written).
        logger.warn({ err, riderId, orderId }, 'Rider assign notification failed');
      }
    },
    // Delivery Matching surge seam — rule-based until a Dynamic Pricing service exists
    getSurgeMultiplier: async () => (await currentSurgeStatus(await surgeDeps())).multiplier,
    // Surge zone detection (CONTEXT.md SurgeEvent): per-store demand cells ×
    // idle supply per H3 res-7 zone; offer path consumes the store's zone value.
    getStoreLocation: async (storeId: string) => {
      try {
        const g = await storeGeoOf(storeId, { prisma });
        return g ? { lat: g.lat, lng: g.lng } : null;
      } catch {
        return null;
      }
    },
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
    // Demo store ~ Gurgaon Sector 29
    storeAnchor: { lat: 28.4595, lng: 77.0266 },
    // Valhalla ETA seam (DELIVERY_MATCHING.md): road ETA when VALHALLA_URL
    // set; haversine straight-line proxy otherwise (fail-open).
    etaProvider: createEtaProvider({
      valhallaUrl: process.env['VALHALLA_URL'],
    }),
    locationKv: {
      get: (k) => redis.get(k),
      set: async (k, v, ttl) => {
        await redis.set(k, v, 'EX', ttl);
      },
    },
    geoIndexKv: {
      hgetall: (k) => redis.hgetall(k),
      hset: async (k, f, v) => {
        await redis.hset(k, f, v);
      },
      hdel: async (k, f) => {
        await redis.hdel(k, f);
      },
      get: (k) => redis.get(k),
      set: async (k, v, ttl) => {
        await redis.set(k, v, 'EX', ttl);
      },
      expire: async (k, ttl) => {
        await redis.expire(k, ttl);
      },
    },
    h3IndexKv: {
      hgetall: (k) => redis.hgetall(k),
      hset: async (k, f, v) => {
        await redis.hset(k, f, v);
      },
      hdel: async (k, f) => {
        await redis.hdel(k, f);
      },
      get: (k) => redis.get(k),
      set: async (k, v, ttl) => {
        await redis.set(k, v, 'EX', ttl);
      },
      expire: async (k, ttl) => {
        await redis.expire(k, ttl);
      },
    },
    surgeCacheKv: {
      get: (k) => redis.get(k),
      set: async (k, v, ttl) => {
        await redis.set(k, v, 'EX', ttl);
      },
    },
    surgeAcceptanceKv: {
      get: (k: string) => redis.get(k),
      set: async (k: string, v: string, ttl: number) => {
        await redis.set(k, v, 'EX', ttl);
      },
    },
    escalateToOps: async (orderId: string, reason: string, bestScore: number) => {
      incCounter('dispatch_escalations_total', { reason });
      logger.warn({ orderId, reason, bestScore }, 'Dispatch escalated to Ops: no good match');
      // In production: page on-call, create PagerDuty incident, etc.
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
    isFeatureEnabled,
    transitionOrder: async (orderId, status, actorId) => {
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
  }),
);

app.get('/me', requireAuth, (req: Request, res: Response) => {
  const user = (req as unknown as Record<string, unknown>).user;
  res.json(user);
});

// ADR-024: /auth/me works with bearer OR HttpOnly session cookie.
app.get('/auth/me', requireCookieAuth, (req: Request, res: Response) => {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
  res.json({ sub: user.sub, role: user.role, ...(user.restricted ? { restricted: true } : {}) });
});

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
    });
  }),
);

app.get(
  '/ops/alerts',
  adminLimiter,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({ slaBreaches: await slaBreaches({ order: prisma.order }) });
  }),
);

// Catalog: /stores, /stores/:id/products, /catalog/search (Postgres; Typesense when allowed)
// Stage 18: store rating aggregates; Stage 24: product available stock
app.use(
  createCatalogRoutes({
    isFeatureEnabled,
    getStoreRating: async (storeId) => {
      const s = await readStoreRating(storeId, ratingKv);
      if (!s) return null;
      return { average: s.average, count: s.count };
    },
    getAvailableByProduct: async (storeId, productIds) => {
      const levels = await listStoreLevels(storeId);
      const byId = new Map(levels.map((l) => [l.productId, l.available]));
      const out: Record<string, number> = {};
      for (const id of productIds) {
        out[id] = byId.get(id) ?? 0;
      }
      return out;
    },
  }),
);

// Cart + favorites: Redis-backed when REDIS_URL is up; in-process fallback if Redis fails
const cartRedisKv = {
  get: (k: string) => redis.get(k),
  set: async (k: string, v: string, ttl: number) => {
    await redis.set(k, v, 'EX', ttl);
  },
  del: async (k: string) => {
    await redis.del(k);
  },
};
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
// Reply suggestions (ai-integration-plan.md B.6): local Ollama when LLM_ENABLED=1,
// else deterministic canned drafts inside the module.
app.use(
  '/moderation',
  adminLimiter,
  createModerationRoutes({
    prisma,
    llm:
      env.LLM_ENABLED === '1'
        ? async (text: string) => {
            const gateway = new AiGateway({
              providers: [new OllamaProvider('ollama')],
              budgetPaisa: { 'reply-suggestions': 3_000 },
              onCall: recordAiCall,
            });
            const res = await gateway.generate({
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

const cartDeps = {
  defaultCitySlug: 'gurgaon',
  isFeatureEnabled,
  /** Stage 25: pre-checkout AVAILABLE stock vs cart qty */
  getAvailableForCart: async (storeId: string, productIds: string[]) => {
    const levels = await listStoreLevels(storeId);
    const byId = new Map(levels.map((l) => [l.productId, l.available]));
    const out: Record<string, number> = {};
    for (const id of productIds) {
      out[id] = byId.get(id) ?? 0;
    }
    return out;
  },
  /** SOFT hold on cart add (CONTEXT §4); AVAILABLE → SOFT w/ 60s TTL. */
  softReserveStock: async (storeId: string, lines: { productId: string; quantity: number }[]) => softReserveLines(storeId, lines),
  /** Best-effort SOFT → AVAILABLE on cart remove/abandon. */
  releaseSoftStock: async (storeId: string, lines: { productId: string; quantity: number }[]) => releaseSoftLines(storeId, lines),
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
    (await currentSurgeStatus({ timeZone: await surgeTimeZone(), weatherAt: surgeWeatherAt })).multiplier,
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
    lat,
    lng,
  }: {
    citySlug: string;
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
      { lat: pinLat, lng: pinLng, citySlug },
      { kv: configKv },
    );
    const hit = result.hits.find((h) => h.citySlug === citySlug) ?? result.best;
    if (!hit) {
      throw conflict(`Unknown city: ${citySlug}`, { code: 'CITY_NOT_FOUND', citySlug });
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
  createOrder: (input: Parameters<typeof createOrder>[0]) => {
    incCounter('orders_total', {});
    return createOrder(input, orderStock);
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
};

app.use('/cart', cartLimiter, createCartRoutes(cartDeps));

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

// 60s stale-rider sweeper (LOCATION_INGESTION.md B1.2) — cleans geo-index/H3 entries
// for riders whose location KV TTL has expired (60s no-ping = offline).
const STALE_RIDER_SWEEP_INTERVAL_MS = 60 * 1000;
let staleRiderSweepTimer: ReturnType<typeof setInterval> | null = null;

// Outbound webhook outbox worker (WEBHOOKS_REFERENCE.md §4) — sweeps due
// WebhookDelivery rows every 2s; retries survive restarts via the DB outbox.
const WEBHOOK_WORKER_INTERVAL_MS = 2_000;
let webhookWorkerTimer: ReturnType<typeof setInterval> | null = null;

function startSurgePrecompute() {
  if (surgePrecomputeTimer) return;
  surgePrecomputeTimer = setInterval(async () => {
    try {
      const cached = await precomputeZoneSurgeCache({
        ...(await surgeDeps()),
        surgeCacheKv: {
          get: (k: string) => redis.get(k),
          set: async (k: string, v: string, ttl: number) => {
            await redis.set(k, v, 'EX', ttl);
          },
        },
      });
      if (cached > 0) {
        logger.debug({ cached }, 'Zone surge cache updated');
      }
    } catch (err) {
      logger.warn({ err }, 'Zone surge precompute failed');
    }
  }, SURGE_PRECOMPUTE_INTERVAL_MS);
}

function startStaleRiderSweep() {
  if (staleRiderSweepTimer) return;
  staleRiderSweepTimer = setInterval(async () => {
    try {
      const pattern = 'faltu:rider:loc:*';
      let cursor = '0';
      let swept = 0;
      do {
        const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
        cursor = nextCursor;
        for (const key of keys) {
          const ttl = await redis.ttl(key);
          if (ttl === -2) { // key doesn't exist (expired)
            const riderId = key.replace('faltu:rider:loc:', '');
            // Clean geo-index (geohash) - best effort
            try {
              const gKey = `faltu:geo:rider:${riderId}`;
              const cell = await redis.get(gKey);
              if (cell) await redis.del(gKey);
            } catch { /* ignore */ }
            // Clean H3 index - best effort
            try {
              const h3Key = `faltu:h3:rider:${riderId}`;
              const cell = await redis.get(h3Key);
              if (cell) await redis.del(h3Key);
            } catch { /* ignore */ }
            swept++;
          }
        }
      } while (cursor !== '0');
      if (swept > 0) logger.debug({ swept }, 'Stale rider sweep completed');
    } catch (err) {
      logger.warn({ err }, 'Stale rider sweep failed');
    }
  }, STALE_RIDER_SWEEP_INTERVAL_MS);
}

function startWebhookWorker() {
  if (webhookWorkerTimer) return;
  webhookWorkerTimer = setInterval(async () => {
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
}

// E2 — outbox from PG: order_events is append-only, so a polling publisher
// mirrors every transition to the bus as `order.transitions`. Cursor kept in
// Redis so restarts resume instead of re-publishing. Duplicate-safe by design
// (mirror bus; consumers filter by (orderId, from, to, at)).
const ORDER_EVENTS_BUS_INTERVAL_MS = 5_000;
const ORDER_EVENTS_BUS_BATCH = 200;
const ORDER_EVENTS_CURSOR_KEY = 'faltu:bus:order-events-cursor';
let orderEventsBusTimer: ReturnType<typeof setInterval> | null = null;

async function publishOrderEventsToBus(): Promise<void> {
  if (!busProducer) return;
  let cursor: Date | null = null;
  try {
    const raw = await redis.get(ORDER_EVENTS_CURSOR_KEY);
    if (raw) cursor = new Date(Number(raw));
  } catch {
    // fresh cursor
  }
  const rows = await prisma.orderEvent.findMany({
    where: cursor ? { createdAt: { gt: cursor } } : undefined,
    orderBy: { createdAt: 'asc' },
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
  await redis.set(ORDER_EVENTS_CURSOR_KEY, String(last.createdAt.getTime()));
}

function startOrderEventsBusPublisher() {
  if (orderEventsBusTimer || !env.KAFKA_BROKER) return;
  orderEventsBusTimer = setInterval(async () => {
    try {
      await publishOrderEventsToBus();
    } catch (err) {
      logger.warn({ err }, 'Order-events bus publisher failed');
    }
  }, ORDER_EVENTS_BUS_INTERVAL_MS);
}

// Run once on startup
setImmediate(() => {
  // eslint-disable-next-line @typescript-eslint/no-floating-promises
  (async () => {
    try {
      const cached = await precomputeZoneSurgeCache({
        ...(await surgeDeps()),
        surgeCacheKv: { get: (k: string) => redis.get(k), set: async (k: string, v: string, ttl: number) => { await redis.set(k, v, 'EX', ttl); } },
      });
      if (cached > 0) logger.info({ cached }, 'Initial zone surge cache populated');
    } catch { /* ignore startup failure */ }
  })();
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'faltu monolith started');
  startSurgePrecompute();
  startStaleRiderSweep();
  startWebhookWorker();
  startOrderEventsBusPublisher();
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutdown signal received');
  if (surgePrecomputeTimer) clearInterval(surgePrecomputeTimer);
  if (staleRiderSweepTimer) clearInterval(staleRiderSweepTimer);
  if (webhookWorkerTimer) clearInterval(webhookWorkerTimer);
  if (orderEventsBusTimer) clearInterval(orderEventsBusTimer);
  server.close(() => {
    void Promise.all([prisma.$disconnect(), redis.quit()]).finally(() => {
      logger.info('Connections closed');
      process.exit(0);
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
