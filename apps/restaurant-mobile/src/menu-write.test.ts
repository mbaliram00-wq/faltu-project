import { describe, expect, it } from 'vitest';
import { isCurrentMenuWrite, restockMenuBatch, retireMenuWrite, type MenuWriteOwner } from './menu-write';

const owner = (): MenuWriteOwner => ({ key: 'restock-all', retired: false });
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

describe('restaurant menu write ownership', () => {
  it('retains the same-scope pending lock but fences obsolete callbacks', () => {
    const first = owner();
    const ref = { current: first as MenuWriteOwner | null };
    expect(isCurrentMenuWrite(ref, first)).toBe(true);
    expect(retireMenuWrite(ref, false)).toBeNull();
    expect(ref.current).toBe(first);
    expect(isCurrentMenuWrite(ref, first)).toBe(false);
  });

  it('retires a true account/outlet scope without authorizing an old callback', () => {
    const first = owner();
    const ref = { current: first as MenuWriteOwner | null };
    expect(retireMenuWrite(ref, true)).toBe(first);
    expect(ref.current).toBeNull();
    const second = owner();
    ref.current = second;
    expect(isCurrentMenuWrite(ref, first)).toBe(false);
    expect(isCurrentMenuWrite(ref, second)).toBe(true);
  });

  it('stops the remainder of an in-flight restock batch on retirement', async () => {
    const first = owner();
    const ref = { current: first as MenuWriteOwner | null };
    const gate = deferred();
    const seen: string[] = [];
    const task = restockMenuBatch(['a', 'b'], () => isCurrentMenuWrite(ref, first), async (id) => {
      seen.push(id);
      await gate.promise;
    });
    expect(seen).toEqual(['a']);
    retireMenuWrite(ref, false);
    gate.resolve();
    expect(await task).toBe(false);
    expect(seen).toEqual(['a']);
  });

  it('does not replay or continue after a partial failure', async () => {
    const seen: string[] = [];
    await expect(restockMenuBatch(['a', 'b', 'c'], () => true, async (id) => {
      seen.push(id);
      if (id === 'b') throw new Error('lost acknowledgement');
    })).rejects.toThrow('lost acknowledgement');
    expect(seen).toEqual(['a', 'b']);
  });

  it('waits for each patch before issuing the next', async () => {
    const gate = deferred();
    const seen: string[] = [];
    const task = restockMenuBatch(['a', 'b'], () => true, async (id) => {
      seen.push(id);
      if (id === 'a') await gate.promise;
    });
    expect(seen).toEqual(['a']);
    gate.resolve();
    expect(await task).toBe(true);
    expect(seen).toEqual(['a', 'b']);
  });

  it('does not dispatch an already retired or empty batch', async () => {
    let writes = 0;
    const write = async () => { writes += 1; };
    expect(await restockMenuBatch(['a'], () => false, write)).toBe(false);
    expect(await restockMenuBatch([], () => true, write)).toBe(true);
    expect(writes).toBe(0);
  });
});
