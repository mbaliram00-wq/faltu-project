/**
 * C.4 — MCP Streamable HTTP transport (2025-03-26) over the consumer agent.
 * Framework-agnostic request→response core; the host maps its own req/res.
 * Stateful mode: initialize issues an `Mcp-Session-Id`; later calls must echo
 * it, DELETE terminates. GET would carry server-push — 405 until needed.
 * JSON-RPC 2.0 batches (arrays) processed sequentially in order against one
 * session; notifications contribute no response entry.
 */
import { randomUUID } from 'node:crypto';
import type { McpRequest, McpResponse, McpSession } from './mcp-rpc.js';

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

function isMcpRequest(r: unknown): r is McpRequest {
  return (
    !!r &&
    typeof r === 'object' &&
    !Array.isArray(r) &&
    (r as McpRequest).jsonrpc === '2.0' &&
    typeof (r as McpRequest).method === 'string'
  );
}

function invalidResponse(): McpResponse {
  return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
}

function unknownSession(id: number | string | null): McpHttpOutput {
  // Spec: invalid/expired session → 404; client restarts with initialize.
  return { status: 404, contentType: 'application/json', body: jsonRpcError(id, -32001, 'unknown session') };
}

type SessionResolution =
  | { ok: false; output: McpHttpOutput }
  | { ok: true; sessionId: string; session: McpSession };

/** Resolve the echoed session, or mint a fresh one on initialize (single + batch paths). */
function resolveOrMintSession(
  deps: McpHttpDeps,
  input: McpHttpInput,
  requestId: number | string | null,
  isInit: boolean,
): SessionResolution {
  const existing = input.sessionId ? deps.sessions.get(input.sessionId) : undefined;
  if (!isInit) {
    if (!input.sessionId || !existing) return { ok: false, output: unknownSession(requestId) };
    if (input.tier !== undefined && existing.tier !== input.tier) {
      // Session bound to its initializing tier — never shared across auth levels.
      return { ok: false, output: unknownSession(requestId) };
    }
    return { ok: true, sessionId: input.sessionId, session: existing };
  }
  const sessionId = deps.newSessionId?.() ?? randomUUID();
  const session = deps.createSession(input.tier);
  deps.sessions.set(sessionId, session);
  return { ok: true, sessionId, session };
}

/** Shared POST tail: no responses → 202; SSE frames each response; else JSON (array iff batch). */
function respond(
  sessionId: string,
  accept: string | undefined,
  responses: McpResponse[],
  singleRequest: boolean,
): McpHttpOutput {
  if (responses.length === 0) {
    // JSON-RPC notification(s) — nothing to send; accepted with no content.
    return { status: 202, sessionId };
  }
  if (wantsSse(accept)) {
    return { status: 200, sessionId, contentType: 'text/event-stream', body: responses.map(sseFrame).join('') };
  }
  const payload = singleRequest ? responses[0]! : responses;
  return { status: 200, sessionId, contentType: 'application/json', body: JSON.stringify(payload) };
}

/** JSON-RPC 2.0 batch: sequential in-order against one session (cart ops are stateful). */
async function handleBatch(deps: McpHttpDeps, input: McpHttpInput, batch: unknown[]): Promise<McpHttpOutput> {
  if (batch.length === 0) {
    return { status: 400, contentType: 'application/json', body: jsonRpcError(null, -32600, 'Invalid Request') };
  }

  const hasInit = batch.some((r) => isMcpRequest(r) && r.method === 'initialize');

  if (!hasInit) {
    // Malformed elements are answered per-entry (-32600) before any auth gate.
    if (!batch.some(isMcpRequest)) {
      return {
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify(batch.map(() => invalidResponse())),
      };
    }
  }

  const resolution = resolveOrMintSession(deps, input, null, hasInit);
  if (!resolution.ok) return resolution.output;
  const { sessionId, session } = resolution;

  const responses: McpResponse[] = [];
  for (const el of batch) {
    if (!isMcpRequest(el)) {
      responses.push(invalidResponse());
      continue;
    }
    const res = await session.call(el);
    if (res !== undefined) responses.push(res); // notifications contribute nothing
  }

  return respond(sessionId, input.accept, responses, false);
}

export async function handleMcpHttp(deps: McpHttpDeps, input: McpHttpInput): Promise<McpHttpOutput> {
  if (input.method === 'GET') {
    return { status: 405, contentType: 'application/json', body: jsonRpcError(null, -32001, 'GET streams not supported') };
  }

  const known = input.sessionId ? deps.sessions.get(input.sessionId) : undefined;

  if (input.method === 'DELETE') {
    if (!input.sessionId || !known) {
      return unknownSession(null);
    }
    deps.sessions.delete(input.sessionId);
    return { status: 204 };
  }

  // POST
  const body: unknown = input.body;
  if (Array.isArray(body)) {
    return handleBatch(deps, input, body);
  }
  if (!isMcpRequest(body)) {
    return { status: 400, contentType: 'application/json', body: jsonRpcError(null, -32600, 'Invalid Request') };
  }

  const resolution = resolveOrMintSession(deps, input, body.id ?? null, body.method === 'initialize');
  if (!resolution.ok) return resolution.output;

  const response = await resolution.session.call(body);
  return respond(resolution.sessionId, input.accept, response === undefined ? [] : [response], true);
}
