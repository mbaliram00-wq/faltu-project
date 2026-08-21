/**
 * C.4 — Google A2A (Agent2Agent) adapter over the shopping task layer.
 * Pins the v0.2.6 camelCase JSON-RPC binding (the widely deployed one);
 * v0.3 renames methods to PascalCase — extend the dispatch table when a
 * client demands it. Streaming is declared off in the card and rejected:
 * our pipeline is synchronous (<5s), so tasks complete inside message/send.
 */
import { randomUUID } from 'node:crypto';

export const A2A_VERSION = '0.2.6';

export interface A2aAgentCard {
  name: string;
  description: string;
  url: string;
  version: string;
  capabilities: { streaming: boolean; pushNotifications: boolean };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: { id: string; name: string; description: string; tags: string[] }[];
}

export interface A2aDeps {
  /** Execute one user utterance to a terminal result (summary + artifact data). */
  runTask(text: string): Promise<{ summary: string; data: unknown }>;
  /** Observability seam — the raw failure never reaches the wire response. */
  onTaskError?: (err: unknown) => void;
  now?: () => Date;
}

export interface A2aTask {
  id: string;
  contextId: string;
  status: {
    state: 'submitted' | 'working' | 'completed' | 'failed' | 'canceled';
    timestamp: string;
    message?: { role: 'agent'; parts: { type: string; text?: string }[] };
  };
  history: { role: 'user' | 'agent'; parts: { type: string; text?: string }[] }[];
  artifacts: { artifactId: string; name?: string; parts: { type: string; text?: string; data?: unknown }[] }[];
}

export interface A2aTaskStore {
  get(id: string): A2aTask | undefined;
  set(id: string, task: A2aTask): void;
}

/** In-memory task store (tests + monolith default). Oldest evicted past the cap. */
export function memA2aTasks(maxEntries = 500): A2aTaskStore {
  const m = new Map<string, A2aTask>();
  return {
    get: (id) => m.get(id),
    set: (id, t) => {
      if (!m.has(id) && m.size >= maxEntries) {
        const oldest = m.keys().next().value;
        if (oldest !== undefined) m.delete(oldest);
      }
      m.set(id, t);
    },
  };
}

export function buildAgentCard(opts: { url: string }): A2aAgentCard {
  return {
    name: 'Faltu Shopping Agent',
    description: 'Builds a price-checked quick-commerce cart from a natural-language request.',
    url: opts.url,
    version: A2A_VERSION,
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: [
      {
        id: 'faltu_cart_builder',
        name: 'Cart builder',
        description: 'Turn "milk and bread" into a ready cart proposal with prices.',
        tags: ['shopping', 'cart', 'q-commerce'],
      },
    ],
  };
}

type RpcId = number | string | null;

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: RpcId;
  result?: unknown;
  error?: { code: number; message: string };
}

function err(id: RpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

const TERMINAL = new Set(['completed', 'failed', 'canceled']);

function isoZ(d: Date): string {
  return d.toISOString();
}

export async function handleA2a(
  deps: A2aDeps,
  store: A2aTaskStore,
  body: unknown,
): Promise<JsonRpcResponse> {
  const req = body as { jsonrpc?: string; id?: RpcId; method?: unknown; params?: Record<string, unknown> } | undefined;
  const id = (req?.id ?? null) as RpcId;
  if (!req || typeof req !== 'object' || Array.isArray(req) || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return err(id ?? null, -32600, 'Invalid Request');
  }
  const method = req.method;
  const params = (req.params ?? {}) as Record<string, unknown>;
  const nowDate = () => (deps.now ? deps.now() : new Date());

  if (method === 'message/send') {
    const message = params['message'] as
      | { role?: string; parts?: { type?: string; text?: string }[]; messageId?: string }
      | undefined;
    if (!message || !Array.isArray(message.parts)) return err(id, -32602, 'Invalid params: message.parts required');
    const text = message.parts
      .filter((p) => p?.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join(' ')
      .trim();
    if (!text) return err(id, -32602, 'Invalid params: at least one text part required');

    const now = nowDate();
    const task: A2aTask = {
      id: randomUUID(),
      contextId: randomUUID(),
      status: { state: 'working', timestamp: isoZ(now) },
      history: [{ role: 'user', parts: [{ type: 'text', text }] }],
      artifacts: [],
    };
    try {
      const { summary, data } = await deps.runTask(text);
      task.status = { state: 'completed', timestamp: isoZ(nowDate()) };
      task.artifacts = [
        {
          artifactId: randomUUID(),
          name: 'result',
          parts: [
            { type: 'text', text: summary },
            { type: 'data', data },
          ],
        },
      ];
    } catch (e) {
      // Internal cause stays ops-side (onTaskError); the wire response is generic.
      deps.onTaskError?.(e);
      task.status = {
        state: 'failed',
        timestamp: isoZ(nowDate()),
        message: { role: 'agent', parts: [{ type: 'text', text: 'task failed' }] },
      };
    }
    store.set(task.id, task);
    return { jsonrpc: '2.0', id, result: { task } };
  }

  if (method === 'tasks/get') {
    const id0 = params['id'];
    if (typeof id0 !== 'string') return err(id, -32602, 'Invalid params: id required');
    const t = store.get(id0);
    if (!t) return err(id, -32001, 'Task not found');
    return { jsonrpc: '2.0', id, result: { task: t } };
  }

  if (method === 'tasks/cancel') {
    const id0 = params['id'];
    if (typeof id0 !== 'string') return err(id, -32602, 'Invalid params: id required');
    const t = store.get(id0);
    if (!t) return err(id, -32001, 'Task not found');
    if (TERMINAL.has(t.status.state)) return err(id, -32002, 'Task not cancelable');
    t.status = { state: 'canceled', timestamp: isoZ(nowDate()) };
    store.set(t.id, t);
    return { jsonrpc: '2.0', id, result: { task: t } };
  }

  // streaming (message/stream), push notification configs, etc. — not offered
  return err(id, -32601, `Method not found: ${method}`);
}
