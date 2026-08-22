/**
 * `@faltu/analytics` — in-house analytics SDK (ANALYTICS_INSTRUMENTATION.md,
 * Zepto Lucid pattern). Headless core: track/identify/screen/time, batched
 * sends (max batch size OR flush interval), offline-tolerant queue.
 *
 * SDK rules enforced here: snake_case event names (2), flat property values —
 * nested objects/arrays stripped (3), PII-looking keys scrubbed (1),
 * client-side sampling via sampleRate (6).
 *
 * ponytail: queue persistence via injectable storage lands with the first
 * restart-sensitive host (AsyncStorage); buffer is memory-only until then.
 */
import { randomUUID } from 'node:crypto';

const SNAKE_CASE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const PII_KEY = /phone|email|address/i;

/** Flat key/value event properties (rule 3: no nested objects). */
export type FlatProperties = Record<string, string | number | boolean | null>;

export interface AnalyticsEvent {
  event_id: string;
  timestamp: string;
  event: string;
  properties: FlatProperties;
  [context: string]: unknown;
}

export type Transport = (payload: { events: AnalyticsEvent[] }) => Promise<void>;

/** Durable queue backing (AsyncStorage on mobile, localStorage/Redis on web). */
export interface AnalyticsStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface AnalyticsClientOpts {
  /** One of the 9 canonical app names (buyer-web, delivery-app, …). */
  appName: string;
  appVersion?: string;
  platform?: string;
  /** POST target for the default fetch transport. */
  endpoint?: string;
  /** Custom transport; wins over endpoint+fetchFn. Required if endpoint unset. */
  send?: Transport;
  fetchFn?: typeof fetch;
  /** Rule 4: max events per request — reaching it triggers an immediate flush. */
  maxBatchSize?: number;
  /** Rule 4: flush interval (ms) — whichever comes first with maxBatchSize. */
  flushIntervalMs?: number;
  /** Rule 6: fraction of events kept client-side, 0–1. Default 1. */
  sampleRate?: number;
  /** Rule 5: durable queue backing — pending events survive restarts. */
  storage?: AnalyticsStorage;
  now?: () => Date;
  newEventId?: () => string;
}

function httpTransport(endpoint: string, fetchFn: typeof fetch): Transport {
  return async (payload) => {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`analytics ingest ${res.status}`);
  };
}

/** Scrub rule-1 keys and strip non-flat values (rule 3). */
function cleanProperties(props: Record<string, unknown>): FlatProperties {
  const out: FlatProperties = {};
  for (const [key, value] of Object.entries(props)) {
    if (PII_KEY.test(key)) continue;
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

export interface AnalyticsClient {
  /** Enqueue an event. Returns false when dropped (invalid name or sampled out). */
  track(event: string, properties?: Record<string, unknown>): boolean;
  identify(userId: string, traits?: Record<string, unknown>): void;
  screen(name: string, properties?: Record<string, unknown>): boolean;
  time(event: string): { stop(properties?: Record<string, unknown>): void };
  flush(): Promise<void>;
  close(): Promise<void>;
}

export function createAnalyticsClient(opts: AnalyticsClientOpts): AnalyticsClient {
  const maxBatchSize = opts.maxBatchSize ?? 100;
  const flushIntervalMs = opts.flushIntervalMs ?? 30_000;
  const sampleRate = Math.min(Math.max(opts.sampleRate ?? 1, 0), 1);
  const transport = opts.send ?? (opts.endpoint ? httpTransport(opts.endpoint, opts.fetchFn ?? fetch) : null);
  if (!transport) throw new Error('createAnalyticsClient: send or endpoint required');
  const sendBatch: Transport = transport;
  const now = opts.now ?? (() => new Date());
  const newEventId = opts.newEventId ?? randomUUID;

  let buffer: AnalyticsEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushing = false;
  let closed = false;
  let userCtx: Record<string, unknown> = {};
  const baseCtx: Record<string, unknown> = { app_name: opts.appName };
  if (opts.appVersion !== undefined) baseCtx['app_version'] = opts.appVersion;
  if (opts.platform !== undefined) baseCtx['platform'] = opts.platform;
  const storage = opts.storage;
  const QUEUE_KEY = 'events';

  function persist(): void {
    if (!storage) return;
    storage.set(QUEUE_KEY, JSON.stringify(buffer)).catch(() => {
      /* best-effort persist — queue degrades to memory-only */
    });
  }

  // Seed the queue from durable storage (rule 5); seeded events flush first.
  if (storage) {
    storage
      .get(QUEUE_KEY)
      .then((saved) => {
        if (!saved || closed) return;
        try {
          const parsed = JSON.parse(saved) as AnalyticsEvent[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            buffer = parsed.concat(buffer);
            schedule();
          }
        } catch {
          /* corrupt queue → start clean */
        }
      })
      .catch(() => {
        /* storage unavailable → memory-only queue */
      });
  }

  function schedule(): void {
    if (timer || closed || buffer.length === 0) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, flushIntervalMs);
  }

  async function flush(): Promise<void> {
    if (flushing || closed || buffer.length === 0) return;
    flushing = true;
    const batch = buffer;
    buffer = [];
    try {
      // ponytail: retry batches may exceed maxBatchSize slightly — request cap
      // is a trigger heuristic here, not a hard wire limit.
      await sendBatch({ events: batch });
    } catch {
      // Offline tolerance (rule 5): restore order and try again on next trigger.
      buffer = batch.concat(buffer);
    }
    flushing = false;
    persist();
    schedule();
  }

  function enqueue(event: string, properties: Record<string, unknown> | undefined, extraContext?: Record<string, unknown>): boolean {
    if (closed || !SNAKE_CASE.test(event)) return false;
    if (Math.random() > sampleRate) return false;
    const e: AnalyticsEvent = {
      event_id: newEventId(),
      timestamp: now().toISOString(),
      event,
      ...baseCtx,
      ...userCtx,
      ...extraContext,
      properties: cleanProperties(properties ?? {}),
    };
    buffer.push(e);
    persist();
    if (buffer.length >= maxBatchSize) void flush();
    else schedule();
    return true;
  }

  return {
    track(event, properties) {
      return enqueue(event, properties);
    },
    identify(userId, traits) {
      userCtx = { user_id: userId, ...cleanProperties(traits ?? {}) };
    },
    screen(name, properties) {
      return enqueue('screen_viewed', { screen: name, ...properties });
    },
    time(event) {
      const startedAtMs = now().getTime();
      const valid = SNAKE_CASE.test(event);
      return {
        stop(properties) {
          if (!valid) return;
          enqueue(`${event}_stopped`, {
            total_seconds: Math.round((now().getTime() - startedAtMs) / 1000),
            ...properties,
          });
        },
      };
    },
    async flush() {
      await flush();
    },
    async close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await flush();
    },
  };
}
