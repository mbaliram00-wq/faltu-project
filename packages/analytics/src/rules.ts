/**
 * Shared analytics rules (ANALYTICS_INSTRUMENTATION.md §SDK Rules). One copy
 * on purpose: the client applies them defensively, the ingest endpoint
 * re-applies them because it never trusts the client.
 */

/** Rule 2: snake_case, plus the {domain}:{action} catalog dialect. */
export const SNAKE_CASE = /^[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)*$/;

/** Rule 1: keys that must never appear in event payloads. */
export const PII_KEY = /phone|email|address/i;

export type FlatValue = string | number | boolean | null;
export type FlatProperties = Record<string, FlatValue>;

/** Standard-prop envelope every emitted/ingested event carries. */
export interface AnalyticsEvent {
  event_id: string;
  timestamp: string;
  event: string;
  properties: FlatProperties;
  [context: string]: unknown;
}

/** Rule 1 scrub + rule 3 strip: drop PII keys and non-flat values. */
export function cleanFlatProperties(props: unknown): FlatProperties {
  const out: FlatProperties = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
    if (PII_KEY.test(key)) continue;
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}
