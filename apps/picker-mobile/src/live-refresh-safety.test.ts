import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runLatestRead, runInboxMutation } from './lib/latest-request';

const source = readFileSync(new URL('./hooks/usePicker.ts', import.meta.url), 'utf8');

describe('live read scheduling wiring', () => {
  it('bounds overlapping background requests and retains one trailing refresh', () => {
    expect(source).toContain('if (inFlight) { queued = true; return; }');
    expect(source).toContain('if (queued && isCurrent()) {');
    expect(source).toContain('queued = false;\n          void refreshLive();');
    expect(source).toContain('setInterval(() => void refreshLive(), POLL_MS)');
  });

  it('retires old callbacks and reruns the effect when its scope changes', () => {
    expect(source).toContain('const generation = liveGeneration;');
    expect(source).toContain('generation === sessionGeneration.current');
    expect(source).toContain('sessionGeneration.current += 1;');
    expect(source).toContain('[token, refresh, liveGeneration]');
    expect(source).toContain('getToken: () => isCurrent() ? token : null');
    expect(source).toContain('stopped = true;\n      queued = false;');
    // Mark-read's follow-up GET must not publish a retired session's inbox.
    const alerts = source.slice(source.indexOf('  const markAlertsRead ='), source.indexOf('  const actions: PickerActions'));
    expect(alerts).toContain('!!token && liveGeneration === sessionGeneration.current');
    expect(alerts).toContain('if (!isCurrent()) return;');
    expect(alerts).toContain('runInboxMutation(inboxPending, inboxReadId, isCurrent');
    expect(source).toContain('runLatestRead(inboxReadId, () => isCurrent() && inboxPending.current === 0');
    expect(alerts).toContain('setNotifications(notes)');
    expect(source.match(/inboxPending.current = 0;/g)).toHaveLength(2);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('picker inbox read ownership (behavior)', () => {
  it('never publishes a delayed pre-mutation inbox after a newer read', async () => {
    const sequence = { current: 0 };
    const old = deferred<string>();
    const newer = deferred<string>();
    const published: string[] = [];
    const errors: unknown[] = [];
    const run = (read: () => Promise<string>) => runLatestRead(sequence, () => true, read,
      (value) => published.push(value), (error) => errors.push(error));
    const first = run(() => old.promise);
    sequence.current += 1; // mutation starts
    const second = run(() => newer.promise);
    newer.resolve('read');
    await second;
    old.resolve('unread');
    await first;
    expect(published).toEqual(['read']);
    expect(errors).toEqual([]);
  });

  it('ignores a superseded error but reports a current error', async () => {
    const sequence = { current: 0 };
    const old = deferred<string>();
    const current = deferred<string>();
    const published: string[] = [];
    const errors: unknown[] = [];
    const run = (read: () => Promise<string>) => runLatestRead(sequence, () => true, read,
      (value) => published.push(value), (error) => errors.push(error));
    const first = run(() => old.promise);
    const second = run(() => current.promise);
    current.reject('current failure');
    await second;
    old.reject('stale failure');
    await first;
    expect(published).toEqual([]);
    expect(errors).toEqual(['current failure']);
  });

  it.each(['success', 'error'] as const)('retires old-session %s without invalidating a new session', async (outcome) => {
    const sequence = { current: 0 };
    let generation = 1;
    const old = deferred<string>();
    const newer = deferred<string>();
    const published: string[] = [];
    const errors: unknown[] = [];
    const run = (captured: number, read: () => Promise<string>) => runLatestRead(sequence,
      () => captured === generation, read, (value) => published.push(value), (error) => errors.push(error));
    const first = run(1, () => old.promise);
    generation = 2;
    const second = run(2, () => newer.promise);
    await run(1, () => { throw new Error('retired callback must not start'); });
    if (outcome === 'success') old.resolve('old account');
    else old.reject('old account failure');
    await first;
    newer.resolve('new account');
    await second;
    expect(published).toEqual(['new account']);
    expect(errors).toEqual([]);
    expect(sequence.current).toBe(2);
  });

  it('does not publish after mutation invalidation even before the replacement GET starts', async () => {
    const sequence = { current: 0 };
    const old = deferred<string>();
    const published: string[] = [];
    const errors: unknown[] = [];
    const first = runLatestRead(sequence, () => true, () => old.promise,
      (value) => published.push(value), (error) => errors.push(error));
    sequence.current += 1;
    old.resolve('obsolete');
    await first;
    expect(published).toEqual([]);
    expect(errors).toEqual([]);
  });
});

describe('picker inbox mutation ownership (behavior)', () => {
  it('suppresses reads during overlapping writes and reconciles after the last settles', async () => {
    const pending = { current: 0 };
    const sequence = { current: 0 };
    const first = deferred<void>();
    const second = deferred<void>();
    const old = deferred<string>();
    const published: string[] = [];
    let reads = 0;
    const read = (fn: () => Promise<string>) => runLatestRead(sequence, () => pending.current === 0,
      fn, (value) => published.push(value), () => {});
    const reconcile = () => read(async () => { reads++; return 'read'; });
    const stale = read(() => old.promise);
    const one = runInboxMutation(pending, sequence, () => true, () => first.promise, reconcile);
    const two = runInboxMutation(pending, sequence, () => true, () => second.promise, reconcile);
    await read(async () => { reads++; return 'unread'; });
    old.resolve('unread');
    await stale;
    second.resolve();
    await two;
    expect(reads).toBe(0);
    expect(published).toEqual([]);
    first.resolve();
    await one;
    expect(pending.current).toBe(0);
    expect(reads).toBe(1);
    expect(published).toEqual(['read']);
  });

  it('reconciles after a rejected last write without masking its error', async () => {
    const pending = { current: 0 };
    const sequence = { current: 0 };
    let reads = 0;
    await expect(runInboxMutation(pending, sequence, () => true,
      async () => { throw new Error('write failed'); },
      async () => { reads++; throw new Error('read failed'); })).rejects.toThrow('write failed');
    expect(pending.current).toBe(0);
    expect(reads).toBe(1);
  });

  it('retired write completion cannot change the new session counter or trigger a read', async () => {
    const pending = { current: 0 };
    const sequence = { current: 0 };
    let generation = 1;
    const old = deferred<void>();
    const current = deferred<void>();
    let reads = 0;
    const run = (captured: number, write: () => Promise<void>) =>
      runInboxMutation(pending, sequence, () => generation === captured, write, async () => { reads++; });
    const first = run(1, () => old.promise);
    generation = 2;
    pending.current = 0;
    sequence.current += 1;
    const second = run(2, () => current.promise);
    old.resolve();
    await first;
    expect(pending.current).toBe(1);
    expect(reads).toBe(0);
    current.resolve();
    await second;
    expect(pending.current).toBe(0);
    expect(reads).toBe(1);
  });
});

describe('substitution confirmation recovery wiring', () => {
  it('retires old candidates before the mutation and does not claim a price change', () => {
    const action = source.slice(source.indexOf('      applySubstitute: async'), source.indexOf('      restock: async'));
    expect(action.indexOf('setCandidates(null)')).toBeLessThan(action.indexOf('await api.substituteOrderItem'));
    expect(action).toContain('Customer order total unchanged.');
    expect(action).not.toContain('Order total changed');
  });

  it('does not publish or refresh a retired session after confirmation', () => {
    const confirmation = source.slice(source.indexOf('  const confirm = useCallback'), source.indexOf('  const loadOrderEvents'));
    expect(confirmation).toContain('generation === sessionGeneration.current');
    expect(confirmation).toContain('if (!current()) return;');
    expect(confirmation).toContain("kind: 'unknown', message: recovery");
    expect(confirmation).toContain('if (current()) {\n        inFlight.current = false;');
  });
});
