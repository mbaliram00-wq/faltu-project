/**
 * Multi-Region Disaster Recovery controller (Roadmap Phase 3):
 * active-passive failover for the core OrderService. The infra (replicated
 * secondaries, DNS switch) is a seam — this module owns the decision logic:
 * quorum-based failure detection, fencing before promotion (split-brain
 * guard), replay-offset checkpointing, recovery to standby.
 */

export type DrState =
  | 'STANDBY' // primary healthy, secondary passive
  | 'DEGRADED' // some probes failing, below quorum
  | 'PRIMARY_DOWN' // quorum reached → failover window
  | 'FAILING_OVER' // fencing/promotion in progress
  | 'FAILED_OVER' // secondary active, primary fenced
  | 'RECOVERING'; // old primary healthy again, rejoining as standby

export interface DrStatus {
  state: DrState;
  /** consecutive probe failures on the primary */
  failureStreak: number;
  /** last successful primary heartbeat (ISO) */
  lastPrimaryHeartbeat?: string;
  /** promotion happened at */
  failedOverAt?: string;
  /** last processed event offset (replay checkpoint) */
  replayOffset?: string;
  /** reason of current state (for alerting) */
  reason?: string;
}

export interface DrSeams {
  /** heartbeat probe: resolves true when primary is healthy */
  probePrimary: () => Promise<boolean>;
  /** fence the old primary — revoke write creds; must succeed before promote */
  fencePrimary: () => Promise<boolean>;
  /** promote secondary to active (e.g. DNS/connection string switch) */
  promoteSecondary: () => Promise<void>;
  /** replay missed events from offset (bounded by replayLimit) */
  replay: (fromOffset: string | undefined, limit: number) => Promise<{ offset: string; replayed: number }>;
}

export interface DrConfig {
  /** consecutive failures before declaring PRIMARY_DOWN */
  quorum: number;
  /** max events replayed per failover */
  replayLimit?: number;
}

export const DEFAULT_DR_CONFIG: DrConfig = { quorum: 3, replayLimit: 10_000 };

export class DrController {
  private readonly kv: DrKv;
  private readonly seams: DrSeams;
  private readonly config: DrConfig;

  constructor(kv: DrKv, seams: DrSeams, config: DrConfig = DEFAULT_DR_CONFIG) {
    this.kv = kv;
    this.seams = seams;
    this.config = config;
  }

  /** Periodic tick (cron seam): probe, transition state, act on failover. */
  async tick(nowIso?: string): Promise<DrStatus> {
    let status = await this.getStatus();
    const healthy = await this.seams.probePrimary();
    const now = nowIso ?? new Date().toISOString();

    if (healthy) {
      status.failureStreak = 0;
      status.lastPrimaryHeartbeat = now;
      if (status.state === 'PRIMARY_DOWN' || status.state === 'FAILING_OVER') {
        // primary recovered before promotion completed — stand down
        status.state = 'STANDBY';
        status.reason = 'primary recovered pre-promotion';
      } else if (status.state === 'FAILED_OVER') {
        status.state = 'RECOVERING';
        status.reason = 'old primary healthy, rejoining as standby';
      } else if (status.state === 'STANDBY' || status.state === 'DEGRADED' || status.state === 'RECOVERING') {
        status.state = 'STANDBY';
        status.reason = undefined;
      }
      await this.save(status);
      return status;
    }

    // primary unhealthy
    status.failureStreak += 1;
    if (status.state === 'STANDBY' || status.state === 'DEGRADED' || status.state === 'RECOVERING') {
      status.state = status.failureStreak >= this.config.quorum ? 'PRIMARY_DOWN' : 'DEGRADED';
    }
    if (status.state === 'PRIMARY_DOWN') {
      status = await this._failover(status, now);
    } else if (status.state === 'FAILED_OVER') {
      // already promoted; keep last heartbeat stale
      status.reason = 'primary still down after failover';
    }
    await this.save(status);
    return status;
  }

  async getStatus(): Promise<DrStatus> {
    const raw = await this.kv.get(STATUS_KEY);
    if (raw) return JSON.parse(raw) as DrStatus;
    return { state: 'STANDBY', failureStreak: 0 };
  }

  async save(status: DrStatus): Promise<void> {
    await this.kv.set(STATUS_KEY, JSON.stringify(status));
  }

  /** Reset for recovery/ops: back to STANDBY with fresh streak. */
  async reset(reason = 'manual reset'): Promise<DrStatus> {
    const status: DrStatus = { state: 'STANDBY', failureStreak: 0, reason };
    await this.save(status);
    return status;
  }

  private async _failover(status: DrStatus, nowIso: string): Promise<DrStatus> {
    status.state = 'FAILING_OVER';
    status.reason = 'quorum reached, fencing primary';
    await this.save(status);
    // split-brain guard: fence must succeed BEFORE promotion
    const fenced = await this.seams.fencePrimary();
    if (!fenced) {
      status.state = 'PRIMARY_DOWN';
      status.reason = 'fencing failed — NOT promoting (split-brain guard)';
      await this.save(status);
      return status;
    }
    await this.seams.promoteSecondary();
    // replay missed events from the last checkpoint
    const replay = await this.seams.replay(status.replayOffset, this.config.replayLimit ?? 10_000);
    status.state = 'FAILED_OVER';
    status.failedOverAt = nowIso;
    status.replayOffset = replay.offset;
    status.reason = `failed over; replayed ${replay.replayed} events`;
    await this.save(status);
    return status;
  }
}

export interface DrKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const STATUS_KEY = 'werone:dr:status';

/** In-memory KV for tests/dev. */
export function memDrKv(): DrKv {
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

export { drRoutes } from './routes.js';
export type { DrRouteDeps } from './routes.js';
