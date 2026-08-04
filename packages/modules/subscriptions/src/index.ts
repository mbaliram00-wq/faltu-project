/**
 * Subscription & Loyalty (Roadmap Phase 5 — Zepto Club pattern): invite-only
 * membership (₹99/mo), benefits (5% cashback Z-Coins, priority delivery),
 * loyalty point accrual/redeem. Paisa-exact loyalty ledger. Invite-only
 * exclusivity per roadmap correction — no blanket discounts.
 */

export interface Membership {
  userId: string;
  tier: 'pro';
  status: 'active' | 'expired' | 'cancelled';
  startedAt: string;
  /** absolute expiry (monthly cycle) */
  expiresAt: string;
  /** how acquired: invite code or renewal */
  via: string;
}

export interface Benefits {
  cashbackPct: number;
  priorityDelivery: boolean;
}

export const PRO_BENEFITS: Benefits = { cashbackPct: 5, priorityDelivery: true };

export interface InviteCode {
  code: string;
  issuedBy: string;
  usedBy?: string;
  usedAt?: string;
  maxUses: number;
  uses: number;
}

export interface SubscriptionsKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface SubscriptionConfig {
  pricePaisaPerMonth: number;
  monthLengthMs?: number;
}

export const DEFAULT_CONFIG: SubscriptionConfig = { pricePaisaPerMonth: 9_900, monthLengthMs: 30 * 86_400_000 };

const MEMBERSHIP_KEY = (userId: string) => `werone:sub:mem:${userId}`;
const INVITE_KEY = (code: string) => `werone:sub:invite:${code.toUpperCase()}`;
const COINS_KEY = (userId: string) => `werone:sub:coins:${userId}`;

export interface CoinLedger {
  balancePaisa: number;
  /** cashback accrual history summary (full ledger is an event stream) */
  totalEarnedPaisa: number;
  totalRedeemedPaisa: number;
}

/** Z-Coins: 5% of order value as loyalty credit (1 coin = 1 paisa). */
export function cashbackPaisa(orderPaisa: number, pct: number): number {
  return Math.round((orderPaisa * pct) / 100);
}

export function isActive(m: Membership, atIso: string): boolean {
  return m.status === 'active' && Date.parse(m.expiresAt) > Date.parse(atIso);
}

export class SubscriptionService {
  private readonly kv: SubscriptionsKv;
  private readonly config: SubscriptionConfig;

  constructor(kv: SubscriptionsKv, config: SubscriptionConfig = DEFAULT_CONFIG) {
    this.kv = kv;
    this.config = config;
  }

  // ---------- membership ----------

  /** Invite-only grant (Zepto Club pattern). */
  async grantViaInvite(opts: { userId: string; code: string; at?: string }): Promise<Membership> {
    const code = opts.code.toUpperCase();
    const invite = await this.getInvite(code);
    if (!invite) throw new Error('invalid invite code');
    if (invite.uses >= invite.maxUses) throw new Error('invite exhausted');
    const existing = await this.getMembership(opts.userId);
    if (existing) throw new Error('already a member');
    const at = new Date(opts.at ?? Date.now());
    invite.uses += 1;
    invite.usedBy = opts.userId;
    invite.usedAt = at.toISOString();
    await this.kv.set(INVITE_KEY(code), JSON.stringify(invite));
    return this._createMembership(opts.userId, at, `invite:${code}`);
  }

  /** Renewal (paid). */
  async renew(userId: string, at?: string): Promise<Membership> {
    const existing = await this.getMembership(userId);
    if (!existing) throw new Error('no membership to renew');
    const now = new Date(at ?? Date.now());
    const base = isActive(existing, now.toISOString()) ? Date.parse(existing.expiresAt) : now.getTime();
    existing.expiresAt = new Date(base + this.config.monthLengthMs!).toISOString();
    existing.status = 'active';
    existing.via = 'renewal';
    await this.kv.set(MEMBERSHIP_KEY(userId), JSON.stringify(existing));
    return existing;
  }

  async cancel(userId: string): Promise<Membership | null> {
    const m = await this.getMembership(userId);
    if (!m) return null;
    m.status = 'cancelled';
    await this.kv.set(MEMBERSHIP_KEY(userId), JSON.stringify(m));
    return m;
  }

  async getMembership(userId: string): Promise<Membership | null> {
    const raw = await this.kv.get(MEMBERSHIP_KEY(userId));
    return raw ? (JSON.parse(raw) as Membership) : null;
  }

  /** Entitlement check at checkout. */
  async benefitsFor(userId: string, atIso: string): Promise<Benefits | null> {
    const m = await this.getMembership(userId);
    if (!m || !isActive(m, atIso)) return null;
    return PRO_BENEFITS;
  }

  // ---------- invite codes ----------

  async issueInvite(opts: { code: string; issuedBy: string; maxUses?: number }): Promise<InviteCode> {
    const code = opts.code.toUpperCase();
    const invite: InviteCode = {
      code,
      issuedBy: opts.issuedBy,
      maxUses: opts.maxUses ?? 1,
      uses: 0,
    };
    await this.kv.set(INVITE_KEY(code), JSON.stringify(invite));
    return invite;
  }

  async getInvite(code: string): Promise<InviteCode | null> {
    const raw = await this.kv.get(INVITE_KEY(code));
    return raw ? (JSON.parse(raw) as InviteCode) : null;
  }

  // ---------- Z-Coins (loyalty) ----------

  /** Accrue cashback on an order (member only). */
  async accrueCoins(userId: string, orderPaisa: number, atIso: string): Promise<number> {
    const benefits = await this.benefitsFor(userId, atIso);
    if (!benefits) return 0;
    const earned = cashbackPaisa(orderPaisa, benefits.cashbackPct);
    if (earned <= 0) return 0;
    const ledger = await this._ledger(userId);
    ledger.balancePaisa += earned;
    ledger.totalEarnedPaisa += earned;
    await this.kv.set(COINS_KEY(userId), JSON.stringify(ledger));
    return earned;
  }

  async getCoins(userId: string): Promise<CoinLedger> {
    return this._ledger(userId);
  }

  /** Redeem coins as checkout credit (never negative). */
  async redeemCoins(userId: string, amountPaisa: number): Promise<{ redeemedPaisa: number; balancePaisa: number }> {
    const ledger = await this._ledger(userId);
    const redeemed = Math.min(amountPaisa, ledger.balancePaisa);
    ledger.balancePaisa -= redeemed;
    ledger.totalRedeemedPaisa += redeemed;
    await this.kv.set(COINS_KEY(userId), JSON.stringify(ledger));
    return { redeemedPaisa: redeemed, balancePaisa: ledger.balancePaisa };
  }

  private async _ledger(userId: string): Promise<CoinLedger> {
    const raw = await this.kv.get(COINS_KEY(userId));
    if (raw) return JSON.parse(raw) as CoinLedger;
    return { balancePaisa: 0, totalEarnedPaisa: 0, totalRedeemedPaisa: 0 };
  }

  private async _createMembership(userId: string, at: Date, via: string): Promise<Membership> {
    const m: Membership = {
      userId,
      tier: 'pro',
      status: 'active',
      startedAt: at.toISOString(),
      expiresAt: new Date(at.getTime() + this.config.monthLengthMs!).toISOString(),
      via,
    };
    await this.kv.set(MEMBERSHIP_KEY(userId), JSON.stringify(m));
    return m;
  }
}

/** In-memory KV for tests/dev. */
export function memSubscriptionsKv(): SubscriptionsKv {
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

export { subscriptionRoutes } from './routes.js';
export type { SubscriptionRouteDeps } from './routes.js';
