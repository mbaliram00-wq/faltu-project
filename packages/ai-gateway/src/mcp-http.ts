/**
 * C.4 — MCP Streamable HTTP transport (2025-03-26) over the consumer agent.
 * Framework-agnostic request→response core; the host maps its own req/res.
 * Stateful mode: initialize issues an `Mcp-Session-Id`; later calls must echo
 * it, DELETE terminates. GET would carry server-push — 405 until needed.
 *
 * ponytail: JSON-RPC batches (arrays) rejected -32600; single-request mode
 * only, add batching if a client demands it.
 */
import { randomUUID } from 'node:crypto';
import type { McpRequest, McpSession } from './mcp-rpc.js';

export interface McpHttpDeps {
  /** Create a session on initialize; the request's resolved tier is passed in so the session binds to it. */
  createSession(tier?: string): McpSession;
  /** Session store — Map-like so the host picks TTL/persistence. */
  sessions: {
    get(id: string): McpSession | undefined;
    set(id: string, session: McpSession): void;
    delete(id: string): boolean;
  };
  newSessionId?(): string;
}

export interface McpHttpInput {
  method: 'POST' | 'GET' | 'DELETE';
  body?: unknown;
  /** Echoed `Mcp-Session-Id` from the client. */
  sessionId?: string;
  accept?: string;
  /**
   * Auth tier resolved from THIS request's credentials. A session is bound to
   * the tier that initialized it; a mismatch → 404 so a low-privilege key
   * cannot ride a session minted under a higher one.
   */
  tier?: string;
}

export interface McpHttpOutput {
  status: number;
  /** Set on initialize — host sends as the Mcp-Session-Id header. */
  sessionId?: string;
  contentType?: 'application/json' | 'text/event-stream';
  body?: string;
}

/** In-memory session store (tests + monolith default). */
export function memMcpSessions(): McpHttpDeps['sessions'] {
  const m = new Map<string, McpSession>();
  return {
    get: (id) => m.get(id),
    set: (id, s) => void m.set(id, s),
    delete: (id) => m.delete(id),
  };
}

function jsonRpcError(id: number | string | null, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
}

function sseFrame(payload: unknown): string {
  return `event: message\ndata: ${JSON.stringify(payload)}\n\n`;
}

function wantsSse(accept?: string): boolean {
  return typeof accept === 'string' && accept.includes('text/event-stream');
}

export async function handleMcpHttp(deps: McpHttpDeps, input: McpHttpInput): Promise<McpHttpOutput> {
  if (input.method === 'GET') {
    return { status: 405, contentType: 'application/json', body: jsonRpcError(null, -32001, 'GET streams not supported') };
  }

  const known = input.sessionId ? deps.sessions.get(input.sessionId) : undefined;

  if (input.method === 'DELETE') {
    if (!input.sessionId || !known) {
      return { status: 404, contentType: 'application/json', body: jsonRpcError(null, -32001, 'unknown session') };
    }
    deps.sessions.delete(input.sessionId);
    return { status: 204 };
  }

  // POST
  const body = input.body as McpRequest | undefined;
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    (body as McpRequest).jsonrpc !== '2.0' ||
    typeof (body as McpRequest).method !== 'string'
  ) {
    return { status: 400, contentType: 'application/json', body: jsonRpcError(null, -32600, 'Invalid Request') };
  }

  const isInit = body.method === 'initialize';
  if (!isInit && (!input.sessionId || !known)) {
    // Spec: invalid/expired session → 404; client restarts with initialize.
    return { status: 404, contentType: 'application/json', body: jsonRpcError(body.id ?? null, -32001, 'unknown session') };
  }
  if (!isInit && input.tier !== undefined && known!.tier !== input.tier) {
    // Session bound to its initializing tier — never shared across auth levels.
    return { status: 404, contentType: 'application/json', body: jsonRpcError(body.id ?? null, -32001, 'unknown session') };
  }

  let sessionId = input.sessionId!;
  let session = known!;
  if (isInit) {
    sessionId = deps.newSessionId?.() ?? randomUUID();
    session = deps.createSession(input.tier);
    deps.sessions.set(sessionId, session);
  }

  const response = await session.call(body);

  if (response === undefined) {
    // JSON-RPC notification — nothing to send; accepted with no content.
    return { status: 202, sessionId };
  }

  if (wantsSse(input.accept)) {
    return { status: 200, sessionId, contentType: 'text/event-stream', body: sseFrame(response) };
  }
  return { status: 200, sessionId, contentType: 'application/json', body: JSON.stringify(response) };
}
