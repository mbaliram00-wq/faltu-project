import { describe, it, expect } from 'vitest';
import {
  automationTier,
  requiredFleetSize,
  fleetCapacityPicksHr,
  capacityRatio,
  AmrFleetService,
  memAmrKv,
} from './robotics.js';

describe('automation tiers (§3.6.6)', () => {
  it('maps orders/day to tier with picks/hr bands', () => {
    expect(automationTier(200)).toEqual({ tier: 'manual', picksPerHr: [80, 100] });
    expect(automationTier(500)).toEqual({ tier: 'amr', picksPerHr: [120, 150] });
    expect(automationTier(900)).toEqual({ tier: 'asrs', picksPerHr: [200, 400] });
  });
});

describe('fleet sizing + capacity', () => {
  it('sizes fleet from demand', () => {
    // 500 orders/day × 10 picks = 5,000 picks; 150 picks/hr × 8h = 1,200/robot → 5 robots
    expect(requiredFleetSize({ ordersPerDay: 500, picksPerOrder: 10, shiftHours: 8, picksPerRobotHr: 150 })).toBe(5);
  });

  it('capacity ratio drives fallback (<50% → manual picking)', () => {
    expect(capacityRatio(60, 120)).toBe(50); // at threshold — still AMR
    expect(capacityRatio(59, 120)).toBe(49); // below → manual
    expect(fleetCapacityPicksHr(3, 150)).toBe(450);
  });
});

describe('AmrFleetService (KV prototype)', () => {
  it('registers robots and reports fleet status', async () => {
    const svc = new AmrFleetService(memAmrKv());
    await svc.registerRobot({ id: 'amr_1', maxPicksHr: 150 });
    await svc.registerRobot({ id: 'amr_2', maxPicksHr: 150 });
    const status = await svc.fleetStatus();
    expect(status.available).toBe(2);
    expect(status.mode).toBe('amr');
  });

  it('takes robots out of service on fault or low battery', async () => {
    const svc = new AmrFleetService(memAmrKv());
    await svc.registerRobot({ id: 'amr_1', maxPicksHr: 150 });
    await svc.registerRobot({ id: 'amr_2', maxPicksHr: 150 });
    await svc.telemetry('amr_1', { batteryPct: 12, motorOk: true, lidarOk: true });
    await svc.telemetry('amr_2', { batteryPct: 90, motorOk: false, lidarOk: true });
    const status = await svc.fleetStatus();
    expect(status.charging).toBe(1);
    expect(status.faulted).toBe(1);
    expect(status.available).toBe(0);
    expect(status.mode).toBe('manual'); // 0 of 2 = <50% capacity
  });

  it('flags predictive maintenance before hard failure', async () => {
    const svc = new AmrFleetService(memAmrKv());
    await svc.registerRobot({ id: 'amr_1', maxPicksHr: 150 });
    const r = await svc.telemetry('amr_1', { batteryPct: 35, motorOk: true, lidarOk: true });
    expect(r.predictive).toContain('schedule_charge');
  });

  it('keeps a per-robot maintenance log', async () => {
    const svc = new AmrFleetService(memAmrKv());
    await svc.registerRobot({ id: 'amr_1', maxPicksHr: 150 });
    await svc.telemetry('amr_1', { batteryPct: 90, motorOk: true, lidarOk: true });
    await svc.telemetry('amr_1', { batteryPct: 30, motorOk: true, lidarOk: false });
    const log = await svc.maintenanceLog('amr_1');
    expect(log.length).toBe(2);
    expect(log[1]!.lidarOk).toBe(false);
  });

  it('reverts to manual mode when fleet drops below 50% capacity for demand', async () => {
    const svc = new AmrFleetService(memAmrKv());
    await svc.registerRobot({ id: 'amr_1', maxPicksHr: 150 });
    await svc.registerRobot({ id: 'amr_2', maxPicksHr: 150 });
    await svc.telemetry('amr_1', { batteryPct: 90, motorOk: false, lidarOk: true });
    const plan = await svc.planForDemand({ ordersPerDay: 500, picksPerOrder: 10, shiftHours: 8 });
    expect(plan.requiredRobots).toBe(5);
    expect(plan.mode).toBe('manual'); // 1 available robot, 150 picks/hr ≪ 50% of 1,200
  });
});
