/**
 * Dark Store Robotics (Roadmap Phase 5, §3.6.6): AMR-assisted picking.
 * Throughput tiers, fleet sizing, capacity-fallback to manual picking, and
 * predictive maintenance (battery/motor/LiDAR health). KV prototype — AMR
 * gRPC control plane + Redpanda order.picked/order.packed triggers are the
 * deferred transport seam.
 */

export type AutomationTier = 'manual' | 'amr' | 'asrs';
export type RobotStatus = 'available' | 'charging' | 'faulted';

export interface TierSpec {
  tier: AutomationTier;
  /** picks/hr band for the tier (manual 80-100, AMR 120-150, ASRS 200-400). */
  picksPerHr: [number, number];
}

/** §3.6.6: tier thresholds by orders/day per store. */
export function automationTier(ordersPerDay: number): TierSpec {
  if (ordersPerDay < 300) return { tier: 'manual', picksPerHr: [80, 100] };
  if (ordersPerDay < 800) return { tier: 'amr', picksPerHr: [120, 150] };
  return { tier: 'asrs', picksPerHr: [200, 400] };
}

/** Robots needed to cover demand: ceil(demand / (rate × shiftHours)). */
export function requiredFleetSize(opts: {
  ordersPerDay: number;
  picksPerOrder: number;
  shiftHours: number;
  picksPerRobotHr: number;
}): number {
  const demand = opts.ordersPerDay * opts.picksPerOrder;
  const perRobot = opts.picksPerRobotHr * opts.shiftHours;
  if (perRobot <= 0) return 0;
  return Math.ceil(demand / perRobot);
}

export function fleetCapacityPicksHr(robots: number, picksPerRobotHr: number): number {
  return robots * picksPerRobotHr;
}

/** Available vs required capacity %. Fallback rule: <50% → manual picking. */
export function capacityRatio(available: number, required: number): number {
  if (required <= 0) return 100;
  return Math.round((available / required) * 100);
}

export interface AmrRobot {
  id: string;
  maxPicksHr: number;
  batteryPct: number;
  motorOk: boolean;
  lidarOk: boolean;
  status: RobotStatus;
  /** Predictive flags before hard failure: schedule_charge, service_due. */
  predictive: string[];
  updatedAt: string;
}

export interface TelemetrySample {
  batteryPct: number;
  motorOk: boolean;
  lidarOk: boolean;
  at: string;
}

export interface FleetPlan {
  tier: TierSpec;
  requiredRobots: number;
  availableRobots: number;
  availableCapacityPicksHr: number;
  requiredCapacityPicksHr: number;
  capacityRatioPct: number;
  mode: 'amr' | 'manual';
}

export interface AmrKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const ROBOT_KEY = (id: string) => `werone:amr:robot:${id}`;
const LOG_KEY = (id: string) => `werone:amr:log:${id}`;
const INDEX_KEY = 'werone:amr:robots';

/** Battery below this → robot docks (unavailable). */
const CHARGE_THRESHOLD_PCT = 20;
/** Battery below this → predictively schedule a charge. */
const PREDICTIVE_CHARGE_PCT = 40;

export class AmrFleetService {
  private readonly kv: AmrKv;

  constructor(kv: AmrKv) {
    this.kv = kv;
  }

  async registerRobot(input: { id: string; maxPicksHr: number }): Promise<AmrRobot> {
    const r: AmrRobot = {
      id: input.id,
      maxPicksHr: input.maxPicksHr,
      batteryPct: 100,
      motorOk: true,
      lidarOk: true,
      status: 'available',
      predictive: [],
      updatedAt: new Date().toISOString(),
    };
    await this.kv.set(ROBOT_KEY(r.id), JSON.stringify(r));
    const idx = JSON.parse((await this.kv.get(INDEX_KEY)) ?? '[]') as string[];
    if (!idx.includes(r.id)) {
      idx.push(r.id);
      await this.kv.set(INDEX_KEY, JSON.stringify(idx));
    }
    return r;
  }

  async listRobots(): Promise<AmrRobot[]> {
    const ids = JSON.parse((await this.kv.get(INDEX_KEY)) ?? '[]') as string[];
    const out: AmrRobot[] = [];
    for (const id of ids) {
      const raw = await this.kv.get(ROBOT_KEY(id));
      if (raw) out.push(JSON.parse(raw) as AmrRobot);
    }
    return out;
  }

  async getRobot(id: string): Promise<AmrRobot | null> {
    const raw = await this.kv.get(ROBOT_KEY(id));
    return raw ? (JSON.parse(raw) as AmrRobot) : null;
  }

  /** Ingest telemetry; derive status + predictive flags; append to log. */
  async telemetry(id: string, sample: { batteryPct: number; motorOk: boolean; lidarOk: boolean }): Promise<AmrRobot> {
    const r = await this.getRobot(id);
    if (!r) throw new Error('robot not found');
    r.batteryPct = sample.batteryPct;
    r.motorOk = sample.motorOk;
    r.lidarOk = sample.lidarOk;
    const predictive: string[] = [];
    if (sample.batteryPct < PREDICTIVE_CHARGE_PCT) predictive.push('schedule_charge');
    if (!sample.motorOk || !sample.lidarOk) predictive.push('service_due');
    r.predictive = predictive;
    if (sample.batteryPct < CHARGE_THRESHOLD_PCT) r.status = 'charging';
    else if (!sample.motorOk || !sample.lidarOk) r.status = 'faulted';
    else r.status = 'available';
    r.updatedAt = new Date().toISOString();
    await this.kv.set(ROBOT_KEY(id), JSON.stringify(r));
    const log = JSON.parse((await this.kv.get(LOG_KEY(id))) ?? '[]') as TelemetrySample[];
    log.push({ batteryPct: sample.batteryPct, motorOk: sample.motorOk, lidarOk: sample.lidarOk, at: r.updatedAt });
    await this.kv.set(LOG_KEY(id), JSON.stringify(log));
    return r;
  }

  async maintenanceLog(id: string): Promise<TelemetrySample[]> {
    return JSON.parse((await this.kv.get(LOG_KEY(id))) ?? '[]') as TelemetrySample[];
  }

  async fleetStatus(): Promise<{
    total: number;
    available: number;
    charging: number;
    faulted: number;
    availableCapacityPicksHr: number;
    totalCapacityPicksHr: number;
    capacityRatioPct: number;
    mode: 'amr' | 'manual';
  }> {
    const robots = await this.listRobots();
    const available = robots.filter((r) => r.status === 'available');
    const totalCapacityPicksHr = robots.reduce((a, r) => a + r.maxPicksHr, 0);
    const availableCapacityPicksHr = available.reduce((a, r) => a + r.maxPicksHr, 0);
    const ratio = capacityRatio(availableCapacityPicksHr, totalCapacityPicksHr);
    return {
      total: robots.length,
      available: available.length,
      charging: robots.filter((r) => r.status === 'charging').length,
      faulted: robots.filter((r) => r.status === 'faulted').length,
      availableCapacityPicksHr,
      totalCapacityPicksHr,
      capacityRatioPct: ratio,
      mode: ratio < 50 ? 'manual' : 'amr',
    };
  }

  /** Demand → tier + fleet + fallback verdict (manual below 50% capacity). */
  async planForDemand(opts: { ordersPerDay: number; picksPerOrder: number; shiftHours: number }): Promise<FleetPlan> {
    const tier = automationTier(opts.ordersPerDay);
    const rate = tier.picksPerHr[1];
    const requiredRobots = requiredFleetSize({ ...opts, picksPerRobotHr: rate });
    const requiredCapacityPicksHr = requiredRobots * rate;
    const availableRobots = (await this.listRobots()).filter((r) => r.status === 'available');
    const availableCapacityPicksHr = availableRobots.reduce((a, r) => a + r.maxPicksHr, 0);
    const ratio = capacityRatio(availableCapacityPicksHr, requiredCapacityPicksHr);
    return {
      tier,
      requiredRobots,
      availableRobots: availableRobots.length,
      availableCapacityPicksHr,
      requiredCapacityPicksHr,
      capacityRatioPct: ratio,
      mode: ratio < 50 ? 'manual' : 'amr',
    };
  }
}

/** In-memory KV for tests/dev. */
export function memAmrKv(): AmrKv {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}
