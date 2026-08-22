/**
 * Server-side ingest validation (ANALYTICS_INSTRUMENTATION.md ingestion
 * stage: validate schema + scrub PII). Mirrors the SDK's client-side rules —
 * the server never trusts the client: PII keys are re-scrubbed and non-flat
 * property values stripped here even if the sender skipped them.
 */
import { PII_KEY, SNAKE_CASE, cleanFlatProperties, type AnalyticsEvent } from './rules.js';

/** Rule 4: max events per ingest request. */
export const MAX_EVENTS_PER_REQUEST = 100;

export type IngestEvent = AnalyticsEvent;

export interface EventBatchResult {
  accepted: IngestEvent[];
  rejected: number;
}

export function validateEventBatch(body: unknown): EventBatchResult {
  const events = (body as { events?: unknown } | null | undefined)?.events;
  if (!Array.isArray(events)) return { accepted: [], rejected: 1 };
  const accepted: IngestEvent[] = [];
  let rejected = 0;
  const seenIds = new Set<string>();
  for (const raw of events.slice(0, MAX_EVENTS_PER_REQUEST)) {
    const e = raw as Partial<IngestEvent> | null;
    if (
      !e ||
      typeof e !== 'object' ||
      typeof e.event !== 'string' ||
      !SNAKE_CASE.test(e.event) ||
      typeof e.event_id !== 'string' ||
      e.event_id.length === 0 ||
      e.event_id.length > 64 ||
      typeof e.timestamp !== 'string' ||
      Number.isNaN(Date.parse(e.timestamp))
    ) {
      rejected++;
      continue;
    }
    // event_id dedup (spec: "Unique event ID (dedup)") — within the batch;
    // ponytail: cross-request dedup needs a store, lands with the warehouse.
    if (seenIds.has(e.event_id)) {
      rejected++;
      continue;
    }
    seenIds.add(e.event_id);
    // Re-scrub context-level keys too — the client is never trusted.
    const ctx: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(e as Record<string, unknown>)) {
      if (key === 'properties' || key === 'event_id' || key === 'timestamp' || key === 'event') continue;
      if (!PII_KEY.test(key) && !(value !== null && typeof value === 'object')) ctx[key] = value;
    }
    accepted.push({
      event_id: e.event_id,
      timestamp: e.timestamp,
      event: e.event,
      properties: cleanFlatProperties(e.properties),
      ...ctx,
    });
  }
  rejected += Math.max(0, events.length - MAX_EVENTS_PER_REQUEST);
  return { accepted, rejected };
}
