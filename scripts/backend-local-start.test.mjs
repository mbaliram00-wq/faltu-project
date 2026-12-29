import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const backend = new URL('../apps/backend/', import.meta.url);
const caller = (path) => ({ parentURL: new URL(path, backend).href });
const directoryError = () => Object.assign(new Error('directory'), { code: 'ERR_UNSUPPORTED_DIR_IMPORT' });

// Capture the resolver without installing a process-wide hook in the Vitest worker.
const registerHooks = vi.hoisted(() => vi.fn());
vi.mock('node:module', () => ({ registerHooks }));

it.each(['monolith', 'ws-gateway'])('keeps the compiled %s workspace launch separate from production', (app) => {
  const { scripts } = JSON.parse(readFileSync(new URL(app + '/package.json', backend), 'utf8'));
  expect(scripts.start).toBe('node dist/server.js');
  expect(scripts['start:local']).toBe('node --import ../workspace-modules.mjs dist/server.js');
});

describe('workspace module resolution', () => {
  let resolve;
  beforeAll(async () => {
    await import('../apps/backend/workspace-modules.mjs');
    expect(registerHooks).toHaveBeenCalledTimes(1);
    resolve = registerHooks.mock.calls[0][0].resolve;
  });

  it.each([
    ['monolith/dist/server.js', '@faltu/modules/order'],
    ['ws-gateway/dist/gateway.js', '@faltu/modules/event-bus'],
  ])('retries directory imports from %s against the built entry point', (path, id) => {
    const context = caller(path);
    const result = { url: 'file:///compiled/dist/index.js' };
    const next = vi.fn().mockImplementationOnce(() => { throw directoryError(); }).mockReturnValue(result);
    expect(resolve(id, context, next)).toBe(result);
    expect(next.mock.calls).toEqual([[id, context], [id + '/dist/index.js', context]]);
  });

  it('respects an existing export map', () => {
    const result = { url: 'file:///mapped.js' };
    const next = vi.fn(() => result);
    expect(resolve('@faltu/modules/order', caller('monolith/dist/server.js'), next)).toBe(result);
    expect(next).toHaveBeenCalledOnce();
  });

  it.each([
    ['monolith/dist/server.js', '@faltu/modules/order/private'],
    ['monolith/dist/server.js', '@faltu/modules/Order'],
    ['monolith/dist/server.js', '@another/modules/order'],
    ['monolith/src/server.ts', '@faltu/modules/order'],
    ['other/dist/server.js', '@faltu/modules/order'],
  ])('preserves directory errors from %s for %s', (path, id) => {
    const error = directoryError();
    const next = vi.fn(() => { throw error; });
    expect(() => resolve(id, caller(path), next)).toThrow(error);
    expect(next).toHaveBeenCalledOnce();
  });

  it.each([false, true])('propagates a missing file unchanged after directory error = %s', (retry) => {
    const missing = Object.assign(new Error('missing file'), { code: 'ERR_MODULE_NOT_FOUND' });
    const next = vi.fn(() => { throw missing; });
    if (retry) next.mockImplementationOnce(() => { throw directoryError(); });
    expect(() => resolve('@faltu/modules/order', caller('monolith/dist/server.js'), next)).toThrow(missing);
    expect(next).toHaveBeenCalledTimes(retry ? 2 : 1);
  });
});
