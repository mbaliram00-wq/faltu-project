import { describe, it, expect, vi } from 'vitest';
import { updateRiderLocation } from './service.js';

type BusEvents = { emit(event: string, data: unknown): Promise<void> };

function fakeBusEvents() {
  const emit = vi.fn().mockResolvedValue(undefined);
  return { busEvents: { emit } as unknown as BusEvents, emit };
}

describe('updateRiderLocation — event bus (Redpanda integration)', () => {
  it('emits location.ping after a validated ping is stored', async () => {
    const { busEvents, emit } = fakeBusEvents();
    const loc = await updateRiderLocation('r1', 12.34, 56.78, { busEvents }, 'ev-bike', {
      speed: 24,
      heading: 90,
      accuracy: 5,
      batteryLevel: 80,
    });

    expect(emit).toHaveBeenCalledTimes(1);
    const [event, data] = emit.mock.calls[0] as [string, Record<string, unknown>];
    expect(event).toBe('location.ping');
    expect(data.riderId).toBe('r1');
    expect(data.lat).toBe(12.34);
    expect(data.lng).toBe(56.78);
    expect(data.speed).toBe(24);
    expect(data.batteryLevel).toBe(80);
    expect(loc.riderId).toBe('r1');
  });

  it('is a no-op without a bus sink — hot path must never break', async () => {
    const loc = await updateRiderLocation('r2', 1, 2, {});
    expect(loc.riderId).toBe('r2');
  });
});