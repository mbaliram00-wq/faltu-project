import { describe, expect, it } from 'vitest';
import { readScopedRider, riderOrderKey, type RiderReadState } from './rider-read';

const valid = { orderId: 'a', status: 'ASSIGNED', riderId: 'r' };
const deferred = () => {
  let resolve!: (value: typeof valid) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<typeof valid>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};

describe('expanded order rider reads', () => {
  it('keys the read to order, outlet and raw status', () => {
    const row = { id: 'a', storeId: 's', status: 'ASSIGNED' };
    const key = riderOrderKey([row], 'a');
    expect(key).not.toBeNull();
    expect(riderOrderKey([{ ...row, status: 'PICKED_UP' }], 'a')).not.toBe(key);
    expect(riderOrderKey([{ ...row, storeId: 'other' }], 'a')).not.toBe(key);
    expect(riderOrderKey([row], 'b')).toBeNull();
  });
  it('publishes current validated assignments', async () => {
    const states: RiderReadState[] = [];
    await readScopedRider('a', () => true, async () => valid, (s) => states.push(s));
    expect(states).toEqual(['loading', { status: 'ASSIGNED', riderId: 'r' }]);
  });
  it.each(['success', 'failure'])('ignores a retired %s response', async (outcome) => {
    const states: RiderReadState[] = [];
    const gate = deferred();
    let current = true;
    const read = readScopedRider('a', () => current, () => gate.promise, (s) => states.push(s));
    current = false;
    if (outcome === 'success') gate.resolve(valid);
    else gate.reject(new Error('404'));
    await read;
    expect(states).toEqual(['loading']);
  });
  it('treats an ambiguous 404 as unavailable', async () => {
    const states: RiderReadState[] = [];
    await readScopedRider('a', () => true, async () => { throw new Error('404'); }, (s) => states.push(s));
    expect(states).toEqual(['loading', 'error']);
  });
  it('rejects mismatched or malformed assignment responses', async () => {
    for (const result of [{ ...valid, orderId: 'b' }, { ...valid, status: '' }, { ...valid, riderId: '' }]) {
      const states: RiderReadState[] = [];
      await readScopedRider('a', () => true, async () => result, (s) => states.push(s));
      expect(states).toEqual(['loading', 'error']);
    }
  });
  it('does not dispatch a retired read', async () => {
    let calls = 0;
    const states: RiderReadState[] = [];
    await readScopedRider('a', () => false, async () => { calls += 1; return valid; }, (s) => states.push(s));
    expect(calls).toBe(0);
    expect(states).toEqual([]);
  });
});
