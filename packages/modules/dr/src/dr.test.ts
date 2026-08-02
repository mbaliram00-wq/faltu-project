import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DrController, memDrKv, type DrSeams } from './index.js';

function seams(over: Partial<DrSeams> = {}): DrSeams {
  return {
    probePrimary: vi.fn(async () => true),
    fencePrimary: vi.fn(async () => true),
    promoteSecondary: vi.fn(async () => {}),
    replay: vi.fn(async (from?: string) => ({ offset: from ? `${from}-next` : 'e100', replayed: 42 })),
    ...over,
  };
}

describe('DrController', () => {
  let kv: ReturnType<typeof memDrKv>;
  let s: ReturnType<typeof seams>;
  let dr: DrController;

  beforeEach(() => {
    kv = memDrKv();
    s = seams();
    dr = new DrController(kv, s, { quorum: 3 });
  });

  it('stays STANDBY on healthy ticks', async () => {
    expect((await dr.tick()).state).toBe('STANDBY');
    expect((await dr.tick()).failureStreak).toBe(0);
    expect(s.promoteSecondary).not.toHaveBeenCalled();
  });

  it('degrades below quorum, promotes at quorum, fences first', async () => {
    s.probePrimary = vi.fn(async () => false);
    expect((await dr.tick()).state).toBe('DEGRADED');
    expect((await dr.tick()).state).toBe('DEGRADED');
    const status = await dr.tick(); // 3rd failure
    expect(status.state).toBe('FAILED_OVER');
    // fence happened before promote (order assertion)
    const fenceOrder = (s.fencePrimary as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    const promoteOrder = (s.promoteSecondary as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    expect(fenceOrder).toBeLessThan(promoteOrder);
    expect(status.replayOffset).toBe('e100');
    expect(status.reason).toContain('replayed 42');
  });

  it('split-brain guard: no promotion when fencing fails', async () => {
    s.probePrimary = vi.fn(async () => false);
    s.fencePrimary = vi.fn(async () => false);
    await dr.tick();
    await dr.tick();
    const status = await dr.tick();
    expect(status.state).toBe('PRIMARY_DOWN');
    expect(s.promoteSecondary).not.toHaveBeenCalled();
    expect(status.reason).toContain('fencing failed');
  });

  it('recovers to STANDBY when old primary healthy after failover', async () => {
    s.probePrimary = vi.fn(async () => false);
    await dr.tick();
    await dr.tick();
    await dr.tick();
    expect((await dr.getStatus()).state).toBe('FAILED_OVER');
    s.probePrimary = vi.fn(async () => true);
    const status = await dr.tick();
    expect(status.state).toBe('RECOVERING');
    const next = await dr.tick();
    expect(next.state).toBe('STANDBY');
  });

  it('stands down if primary recovers before promotion completes', async () => {
    s.probePrimary = vi.fn(async () => false);
    await dr.tick();
    await dr.tick();
    expect((await dr.getStatus()).state).toBe('DEGRADED');
    s.probePrimary = vi.fn(async () => true);
    expect((await dr.tick()).state).toBe('STANDBY');
  });

  it('reset clears state', async () => {
    s.probePrimary = vi.fn(async () => false);
    await dr.tick();
    await dr.tick();
    await dr.tick();
    const status = await dr.reset('post-incident');
    expect(status.state).toBe('STANDBY');
    expect(status.failureStreak).toBe(0);
    expect(status.reason).toBe('post-incident');
  });
});
