import { describe, expect, it } from 'vitest';
import { createForegroundReadGate } from './refresh-policy';

function setup(initialActive: boolean) {
  let reads = 0;
  const gate = createForegroundReadGate(initialActive, () => { reads += 1; });
  return { gate, count: () => reads };
}

describe('foreground-only automatic read recovery', () => {
  it('accepts foreground signals', () => {
    const { gate, count } = setup(true);
    gate.signal();
    gate.signal();
    expect(count()).toBe(2);
  });
  it('suppresses automatic reads in the background', () => {
    const { gate, count } = setup(false);
    gate.signal();
    gate.signal();
    expect(count()).toBe(0);
  });
  it('reconciles once per foreground transition', () => {
    const { gate, count } = setup(false);
    gate.setActive(true);
    gate.setActive(true);
    expect(count()).toBe(1);
  });
  it('recovers on subsequent foreground transitions', () => {
    const { gate, count } = setup(true);
    gate.setActive(false);
    gate.signal();
    gate.setActive(true);
    gate.signal();
    expect(count()).toBe(2);
  });
  it('ignores callbacks after the effect is retired', () => {
    const { gate, count } = setup(false);
    gate.stop();
    gate.setActive(true);
    gate.signal();
    expect(count()).toBe(0);
  });
});
