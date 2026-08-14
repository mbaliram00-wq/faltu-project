/**
 * BNPL / Pay Later (Roadmap Phase 4): credit eligibility, spending limits,
 * installment schedules, delinquency. Pure TS over a string KV (Redis in
 * prod, memory in tests). Money path — all amounts in paisa, integer math,
 * remainder lands on the last installment.
 */

export interface BnplAccount {
  userId: string;
  /** approved credit line in paisa */
  limitPaisa: number;
  /** outstanding (locked) credit in paisa */
  usedPaisa: number;
  /** unpaid installments missed so far */
  delinquentCount: number;
  createdAt: string;
}

export interface Installment {
  orderId: string;
  installmentNumber: number;
  totalInstallments: number;
  amountPaisa: number;
  dueAt: string;
  paid: boolean;
  paidAt?: string;
}

export interface BnplKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export type BnplDecision =
  | { approved: true; installments: Installment[]; schedule: '3x' | '6x'; limitRemainingPaisa: number }
  | { approved: false; reason: 'age' | 'delinquent' | 'over-limit' | 'amount-too-small' };

const ACCOUNT_KEY = (userId: string) => `werone:bnpl:acct:${userId}`;
const INSTALLMENTS_KEY = (userId: string, orderId: string) => `werone:bnpl:inst:${userId}:${orderId}`;
const DELINQUENT_KEY = (userId: string) => `werone:bnpl:delinq:${userId}`;

/** Base line ₹5,000; +₹500 per account-year, cap ₹20,000. */
export function creditLimitPaisa(accountAgeDays: number): number {
  const base = 500_000;
  const years = Math.floor(accountAgeDays / 365);
  return Math.min(base + years * 50_000, 2_000_000);
}

export function eligibility(input: {
  accountAgeDays: number;
  delinquentCount: number;
}): { eligible: true } | { eligible: false; reason: 'age' | 'delinquent' } {
  if (input.accountAgeDays < 30) return { eligible: false, reason: 'age' };
  if (input.delinquentCount >= 2) return { eligible: false, reason: 'delinquent' };
  return { eligible: true };
}

/** 3x or 6x schedule, even split, remainder to last installment. */
export function installmentSchedule(opts: {
  amountPaisa: number;
  orderId: string;
  schedule: '3x' | '6x';
  /** base due time; installments spaced equally over term (weeks) */
  startIso: string;
  termWeeks?: number;
}): Installment[] {
  const n = opts.schedule === '3x' ? 3 : 6;
  const base = Math.floor(opts.amountPaisa / n);
  const remainder = opts.amountPaisa - base * n;
  const termMs = (opts.termWeeks ?? 4) * 7 * 24 * 3600 * 1000;
  const start = Date.parse(opts.startIso);
  const out: Installment[] = [];
  for (let i = 0; i < n; i++) {
    const amountPaisa = base + (i === n - 1 ? remainder : 0);
    out.push({
      orderId: opts.orderId,
      installmentNumber: i + 1,
      totalInstallments: n,
      amountPaisa,
      dueAt: new Date(start + (termMs * (i + 1)) / n).toISOString(),
      paid: false,
    });
  }
  return out;
}

export class BnplService {
  private readonly kv: BnplKv;

  constructor(kv: BnplKv) {
    this.kv = kv;
  }

  async getAccount(userId: string): Promise<BnplAccount | null> {
    const raw = await this.kv.get(ACCOUNT_KEY(userId));
    return raw ? (JSON.parse(raw) as BnplAccount) : null;
  }

  /** Idempotent account bootstrap (limit from age at first use). */
  async ensureAccount(userId: string, accountAgeDays: number): Promise<BnplAccount> {
    const existing = await this.getAccount(userId);
    if (existing) return existing;
    const acct: BnplAccount = {
      userId,
      limitPaisa: creditLimitPaisa(accountAgeDays),
      usedPaisa: 0,
      delinquentCount: await this._delinquentCount(userId),
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(ACCOUNT_KEY(userId), JSON.stringify(acct));
    return acct;
  }

  /** Pre-checkout approval: eligibility + limit + schedule. */
  async approve(opts: {
    userId: string;
    amountPaisa: number;
    orderId: string;
    accountAgeDays: number;
    schedule?: '3x' | '6x';
    now?: string;
  }): Promise<BnplDecision> {
    if (!Number.isInteger(opts.amountPaisa) || opts.amountPaisa <= 0) {
      return { approved: false, reason: 'amount-too-small' };
    }
    const elig = eligibility({
      accountAgeDays: opts.accountAgeDays,
      delinquentCount: await this._delinquentCount(opts.userId),
    });
    if (!elig.eligible) return { approved: false, reason: elig.reason };
    const acct = await this.ensureAccount(opts.userId, opts.accountAgeDays);
    const remaining = acct.limitPaisa - acct.usedPaisa;
    if (opts.amountPaisa > remaining) {
      return { approved: false, reason: 'over-limit' };
    }
    const schedule = opts.schedule ?? '3x';
    const installments = installmentSchedule({
      amountPaisa: opts.amountPaisa,
      orderId: opts.orderId,
      schedule,
      startIso: opts.now ?? new Date().toISOString(),
    });
    return {
      approved: true,
      installments,
      schedule,
      limitRemainingPaisa: remaining - opts.amountPaisa,
    };
  }

  /** Post-checkout: lock credit + persist schedule. */
  async lockCredit(userId: string, orderId: string, amountPaisa: number): Promise<BnplAccount> {
    const acct = await this.getAccount(userId);
    if (!acct) throw new Error(`no BNPL account for ${userId}`);
    acct.usedPaisa += amountPaisa;
    await this.kv.set(ACCOUNT_KEY(userId), JSON.stringify(acct));
    return acct;
  }

  async getInstallments(userId: string, orderId: string): Promise<Installment[]> {
    const raw = await this.kv.get(INSTALLMENTS_KEY(userId, orderId));
    return raw ? (JSON.parse(raw) as Installment[]) : [];
  }

  /** Pay an installment: reduce outstanding, mark paid. */
  async payInstallment(userId: string, orderId: string, installmentNumber: number): Promise<boolean> {
    const list = await this.getInstallments(userId, orderId);
    const inst = list.find((i) => i.installmentNumber === installmentNumber);
    if (!inst || inst.paid) return false;
    inst.paid = true;
    inst.paidAt = new Date().toISOString();
    await this.kv.set(INSTALLMENTS_KEY(userId, orderId), JSON.stringify(list));
    const acct = await this.getAccount(userId);
    if (acct) {
      acct.usedPaisa = Math.max(0, acct.usedPaisa - inst.amountPaisa);
      await this.kv.set(ACCOUNT_KEY(userId), JSON.stringify(acct));
    }
    return true;
  }

  private async _delinquentCount(userId: string): Promise<number> {
    const raw = await this.kv.get(DELINQUENT_KEY(userId));
    return raw ? (Number(raw) as number) : 0;
  }

  /** Call after a missed installment is detected by the ops/cron flow. */
  async recordMissedInstallment(userId: string): Promise<void> {
    const count = await this._delinquentCount(userId);
    await this.kv.set(DELINQUENT_KEY(userId), String(count + 1));
    const acct = await this.getAccount(userId);
    if (acct) {
      acct.delinquentCount = count + 1;
      await this.kv.set(ACCOUNT_KEY(userId), JSON.stringify(acct));
    }
  }

  /** Persist schedule post-checkout (after lockCredit). */
  async saveSchedule(userId: string, orderId: string, installments: Installment[]): Promise<void> {
    await this.kv.set(INSTALLMENTS_KEY(userId, orderId), JSON.stringify(installments));
  }
}

/** In-memory KV for tests/dev. */
export function memBnplKv(): BnplKv {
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

export { bnplRoutes } from './routes.js';
export type { BnplRouteDeps } from './routes.js';
