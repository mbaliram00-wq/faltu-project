import { describe, expect, it } from 'vitest';
import { isCurrentStoreWrite, restockMenuBatch, retireStoreWrite, type StoreWriteOwner } from './menu-write';

const owner = (): StoreWriteOwner => ({ key: 'restock-all', retired: false });
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

describe('restaurant menu write ownership', () => {
  it('retains the same-scope pending lock but fences obsolete callbacks', () => {
    const first = owner();
    const ref = { current: first as StoreWriteOwner | null };
    expect(isCurrentStoreWrite(ref, first)).toBe(true);
    expect(retireStoreWrite(ref, false)).toBeNull();
    expect(ref.current).toBe(first);
    expect(isCurrentStoreWrite(ref, first)).toBe(false);
  });

  it('retires a true account/outlet scope without authorizing an old callback', () => {
    const first = owner();
    const ref = { current: first as StoreWriteOwner | null };
    expect(retireStoreWrite(ref, true)).toBe(first);
    expect(ref.current).toBeNull();
    const second = owner();
    ref.current = second;
    expect(isCurrentStoreWrite(ref, first)).toBe(false);
    expect(isCurrentStoreWrite(ref, second)).toBe(true);
  });

  it('stops the remainder of an in-flight restock batch on retirement', async () => {
    const first = owner();
    const ref = { current: first as StoreWriteOwner | null };
    const gate = deferred();
    const seen: string[] = [];
    const task = restockMenuBatch(['a', 'b'], () => isCurrentStoreWrite(ref, first), async (id) => {
      seen.push(id);
      await gate.promise;
    });
    expect(seen).toEqual(['a']);
    retireStoreWrite(ref, false);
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


describe('category, add-on and intake ownership', () => {
  for (const key of ['cat-timing:Breakfast', 'addon-add:dish', 'intake']) {
    it(`retains ${key} until the pending operation settles`, async () => {
      const first: StoreWriteOwner = { key, retired: false };
      const ref = { current: first as StoreWriteOwner | null };
      const gate = deferred();
      const task = (async () => {
        await gate.promise;
        const published = isCurrentStoreWrite(ref, first);
        if (ref.current === first) ref.current = null;
        return published;
      })();
      retireStoreWrite(ref, false);
      expect(ref.current).toBe(first);
      expect(isCurrentStoreWrite(ref, first)).toBe(false);
      gate.resolve();
      expect(await task).toBe(false);
      expect(ref.current).toBeNull();
    });
  }
  it('does not let a retired account callback release a new owner', async () => {
    const first = owner();
    const ref = { current: first as StoreWriteOwner | null };
    const gate = deferred();
    const task = (async () => {
      await gate.promise;
      const published = isCurrentStoreWrite(ref, first);
      if (ref.current === first) ref.current = null;
      return published;
    })();
    retireStoreWrite(ref, true);
    const second = owner();
    ref.current = second;
    gate.resolve();
    expect(await task).toBe(false);
    expect(ref.current).toBe(second);
    expect(isCurrentStoreWrite(ref, second)).toBe(true);
  });
});
