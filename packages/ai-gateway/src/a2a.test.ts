import { describe, it, expect } from 'vitest';
import { buildAgentCard, handleA2a, memA2aTasks, A2A_VERSION, type A2aDeps } from './a2a.js';

const okDeps: A2aDeps = {
  runTask: async (text) => ({
    summary: `cart for ${text}`,
    data: { items: [{ productId: 'p-1', quantity: 1 }] },
  }),
};

function rpc(id: number | string, method: string, params?: unknown) {
  return { jsonrpc: '2.0' as const, id, method, ...(params === undefined ? {} : { params }) };
}

describe('buildAgentCard', () => {
  it('exposes the faltu shopping skill with no streaming capability', () => {
    const card = buildAgentCard({ url: 'http://localhost:3000/ai/a2a' });
    expect(card.url).toBe('http://localhost:3000/ai/a2a');
    expect(card.capabilities.streaming).toBe(false);
    expect(card.skills[0]?.id).toBe('faltu_cart_builder');
    expect(card.version).toBe(A2A_VERSION);
  });
});

describe('handleA2a — message/send', () => {
  it('runs the task to completion and returns a completed task with artifacts', async () => {
    const out = await handleA2a(
      okDeps,
      memA2aTasks(),
      rpc(1, 'message/send', {
        message: { role: 'user', parts: [{ type: 'text', text: 'milk and bread' }], messageId: 'm-1' },
      }),
    );
    expect(out.error).toBeUndefined();
    const task = (out.result as { task: { status: { state: string }; artifacts: { parts: { text?: string; data?: unknown }[] }[] } }).task;
    expect(task.status.state).toBe('completed');
    const texts = task.artifacts.flatMap((a) => a.parts.map((p) => p.text ?? '')).join('');
    expect(texts).toContain('cart for milk and bread');
    expect(JSON.stringify(task.artifacts)).toContain('p-1');
  });

  it('records the user message in task history with ISO-Z timestamps', async () => {
    const out = await handleA2a(
      okDeps,
      memA2aTasks(),
      rpc(1, 'message/send', {
        message: { role: 'user', parts: [{ type: 'text', text: 'snacks' }], messageId: 'm-2' },
      }),
    );
    const task = (out.result as { task: { history: { role: string }[]; status: { timestamp: string } } }).task;
    expect(task.history.some((m) => m.role === 'user')).toBe(true);
    expect(task.status.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  it('fails the task with a generic message; raw cause goes to onTaskError only', async () => {
    const seen: unknown[] = [];
    const out = await handleA2a(
      {
        runTask: async () => {
          throw new Error('llm down');
        },
        onTaskError: (e) => seen.push(e),
      },
      memA2aTasks(),
      rpc(1, 'message/send', {
        message: { role: 'user', parts: [{ type: 'text', text: 'x' }], messageId: 'm-3' },
      }),
    );
    const task = (out.result as { task: { status: { state: string; message?: { parts: { text?: string }[] } } } }).task;
    expect(task.status.state).toBe('failed');
    expect(JSON.stringify(task.status.message)).not.toContain('llm down');
    expect(task.status.message?.parts[0]?.text).toBe('task failed');
    expect((seen[0] as Error).message).toBe('llm down');
  });

  it('task store evicts oldest past the cap', async () => {
    const store = memA2aTasks(2);
    for (const id of ['a', 'b', 'c']) {
      store.set(id, {
        id,
        contextId: id,
        status: { state: 'completed', timestamp: '2026-08-21T00:00:00Z' },
        history: [],
        artifacts: [],
      });
    }
    expect(store.get('a')).toBeUndefined();
    expect(store.get('c')).toBeDefined();
  });

  it('rejects messages without text parts or without a message (-32602)', async () => {
    const store = memA2aTasks();
    const noParts = await handleA2a(okDeps, store, rpc(1, 'message/send', { message: { role: 'user', parts: [] } }));
    expect(noParts.error?.code).toBe(-32602);
    const noMessage = await handleA2a(okDeps, store, rpc(2, 'message/send', {}));
    expect(noMessage.error?.code).toBe(-32602);
  });
});

describe('handleA2a — tasks/get and tasks/cancel', () => {
  it('returns a stored task; unknown id → -32001', async () => {
    const store = memA2aTasks();
    const sent = await handleA2a(okDeps, store, rpc(1, 'message/send', {
      message: { role: 'user', parts: [{ type: 'text', text: 'q' }], messageId: 'm-4' },
    }));
    const id = (sent.result as { task: { id: string } }).task.id;
    const got = await handleA2a(okDeps, store, rpc(2, 'tasks/get', { id }));
    expect((got.result as { task: { id: string } }).task.id).toBe(id);
    const missing = await handleA2a(okDeps, store, rpc(3, 'tasks/get', { id: 'nope' }));
    expect(missing.error?.code).toBe(-32001);
  });

  it('cancels a non-terminal task; cancelling a terminal task → -32002', async () => {
    const store = memA2aTasks();
    store.set('t-live', {
      id: 't-live',
      contextId: 'c1',
      status: { state: 'working', timestamp: '2026-08-21T00:00:00Z' },
      history: [],
      artifacts: [],
    });
    const cancelled = await handleA2a(okDeps, store, rpc(1, 'tasks/cancel', { id: 't-live' }));
    expect((cancelled.result as { task: { status: { state: string } } }).task.status.state).toBe('canceled');
    const done = await handleA2a(okDeps, store, rpc(2, 'tasks/get', { id: 't-live' }));
    expect((done.result as { task: { status: { state: string } } }).task.status.state).toBe('canceled');
    const again = await handleA2a(okDeps, store, rpc(3, 'tasks/cancel', { id: 't-live' }));
    expect(again.error?.code).toBe(-32002);
  });

  it('cancel without id → -32602; unknown method → -32601; bad envelope → -32600', async () => {
    const store = memA2aTasks();
    const noId = await handleA2a(okDeps, store, rpc(1, 'tasks/cancel', {}));
    expect(noId.error?.code).toBe(-32602);
    const unknownMethod = await handleA2a(okDeps, store, rpc(2, 'message/stream', {}));
    expect(unknownMethod.error?.code).toBe(-32601);
    const badEnvelope = await handleA2a(okDeps, store, { jsonrpc: '2.0', id: 3 } as never);
    expect(badEnvelope.error?.code).toBe(-32600);
  });
});
