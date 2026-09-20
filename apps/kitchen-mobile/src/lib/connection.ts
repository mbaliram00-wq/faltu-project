/**
 * Pure connection / freshness state for the KDS.
 *
 * Kitchen must never present stale operational data as current. The board is
 * poll + WS driven, so this module turns (socket state, last successful load,
 * now) into one honest label the header can render.
 */

export type ConnectionState = 'IDLE' | 'LIVE' | 'RECONNECTING' | 'STALE' | 'OFFLINE';

export interface ConnectionInput {
  /** No token yet — the board is not running at all. */
  hasToken: boolean;
  /** WS socket currently open. */
  socketOpen: boolean;
  /** Last successful board load (ms epoch); null = never loaded. */
  lastLoadedAt: number | null;
  /** Last load attempt failed (network / server). */
  lastAttemptFailed: boolean;
  now: number;
  /** Age past which data is stale even with a healthy socket. */
  staleAfterMs?: number;
}

export const DEFAULT_STALE_AFTER_MS = 45_000;

/** ws-gateway port (monolith is :3000, gateway :3001). */
const GATEWAY_PORT = 3001;

/**
 * Derive the ws-gateway URL from the configured API base so the kitchen needs
 * one env var, not two. `http://host:3000` → `ws://host:3001`.
 */
export function wsUrlFromApi(apiBase: string): string {
  const m = /^(https?):\/\/([^/:]+)(?::\d+)?/i.exec(apiBase);
  if (!m) return `ws://localhost:${GATEWAY_PORT}`;
  const scheme = m[1]!.toLowerCase() === 'https' ? 'wss' : 'ws';
  return `${scheme}://${m[2]!}:${GATEWAY_PORT}`;
}

/** Seconds since the last successful load; null when never loaded. */
export function ageSeconds(lastLoadedAt: number | null, now: number): number | null {
  if (lastLoadedAt == null) return null;
  return Math.max(0, Math.floor((now - lastLoadedAt) / 1000));
}

export function deriveConnection(input: ConnectionInput): ConnectionState {
  const { hasToken, socketOpen, lastLoadedAt, lastAttemptFailed, now } = input;
  const staleAfter = input.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  if (!hasToken) return 'IDLE';
  if (lastAttemptFailed && lastLoadedAt == null) return 'OFFLINE';
  if (lastAttemptFailed) return 'STALE';
  if (lastLoadedAt == null) return 'RECONNECTING';
  if (now - lastLoadedAt > staleAfter) return 'STALE';
  return socketOpen ? 'LIVE' : 'RECONNECTING';
}
