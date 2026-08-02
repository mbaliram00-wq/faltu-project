/**
 * B2B Supply Chain core (Roadmap Phase 3, §3.3.3): supplier accounts,
 * supply-order lifecycle, bulk pricing (MOQ tiers), settlement engine.
 * Money path — integer paisa everywhere; commission = round(gross·pct/100),
 * net = gross − commission − deductions (never negative).
 */

export type SupplierAccount = {
  id: string;
  name: string;
  /** payout cadence */
  payoutCycle: 'weekly' | 'fortnightly';
  /** platform commission % (e.g. 12) */
  commissionPct: number;
  /** flat per-order deduction (paisa) — logistics/QC fee */
  perOrderDeductionPaisa: number;
  productIds: string[];
  createdAt: string;
};

export type SupplyOrder = {
  id: string;
  supplierId: string;
  storeId: string;
  status: 'CREATED' | 'ACCEPTED' | 'REJECTED' | 'FULFILLED';
  items: Array<{ productId: string; quantity: number; unitPaisa: number }>;
  /** bulk tier applied (MOQ) */
  tier: string;
  grossPaisa: number;
  commissionPaisa: number;
  netPaisa: number;
  createdAt: string;
  fulfilledAt?: string;
  /** delivery window slot (B2B pickup/delivery windows) */
  deliveryAt?: string;
};

export type SettlementLine = {
  orderId: string;
  grossPaisa: number;
  commissionPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
};

export type SettlementStatement = {
  id: string;
  supplierId: string;
  /** ISO week start (Monday) or fortnight start */
  cycleStart: string;
  cycleEnd: string;
  lines: SettlementLine[];
  grossPaisa: number;
  commissionPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: 'PENDING' | 'PAID';
  paidAt?: string;
};

export type SupplierKv = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

const ACCOUNT_KEY = (id: string) => `werone:sup:acct:${id}`;
const ORDER_KEY = (id: string) => `werone:sup:order:${id}`;
const SETTLEMENT_KEY = (id: string) => `werone:sup:settle:${id}`;
const SUPPLIER_ORDERS = (supplierId: string) => `werone:sup:orders:${supplierId}`;
const SUPPLIER_SETTLEMENTS = (supplierId: string) => `werone:sup:settlements:${supplierId}`;

/** Bulk pricing: unit price breaks by MOQ tier (ascending). */
export function bulkUnitPricePaisa(basePaisa: number, qty: number, tiers: Array<{ moq: number; unitPaisa: number }>): {
  unitPaisa: number;
  tier: string;
} {
  let tier = 'base';
  let unitPaisa = basePaisa;
  for (const t of tiers) {
    if (qty >= t.moq) {
      unitPaisa = t.unitPaisa;
      tier = `moq${t.moq}`;
    }
  }
  return { unitPaisa, tier };
}

export function commissionOn(grossPaisa: number, commissionPct: number): number {
  return Math.round((grossPaisa * commissionPct) / 100);
}

/** net = gross − commission − deductions, floored at 0. */
export function netOn(grossPaisa: number, commissionPaisa: number, deductionsPaisa: number): number {
  return Math.max(0, grossPaisa - commissionPaisa - deductionsPaisa);
}

/** Settlement cycle window for a date (weekly: Monday start; fortnightly: Monday-aligned 2w). */
export function cycleWindow(iso: string, cycle: 'weekly' | 'fortnightly'): { start: string; end: string } {
  const d = new Date(iso);
  const day = d.getUTCDay(); // 0 Sun … 6 Sat
  const mondayOffset = (day + 6) % 7; // days since Monday
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - mondayOffset);
  monday.setUTCHours(0, 0, 0, 0);
  const start = monday;
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + (cycle === 'weekly' ? 7 : 14));
  return { start: start.toISOString(), end: end.toISOString() };
}

export class SupplierService {
  private readonly kv: SupplierKv;

  constructor(kv: SupplierKv) {
    this.kv = kv;
  }

  // ---------- accounts ----------

  async registerAccount(input: Omit<SupplierAccount, 'id' | 'createdAt'>): Promise<SupplierAccount> {
    const acct: SupplierAccount = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    await this.kv.set(ACCOUNT_KEY(acct.id), JSON.stringify(acct));
    return acct;
  }

  async getAccount(id: string): Promise<SupplierAccount | null> {
    const raw = await this.kv.get(ACCOUNT_KEY(id));
    return raw ? (JSON.parse(raw) as SupplierAccount) : null;
  }

  // ---------- supply orders ----------

  /** Store → supplier purchase order. Bulk tier applied at line level. */
  async createSupplyOrder(input: {
    supplierId: string;
    storeId: string;
    items: Array<{ productId: string; quantity: number }>;
    /** productId → base unit price (from store catalog) */
    baseUnitPaisa: Record<string, number>;
    tiers?: Array<{ moq: number; unitPaisa: number }>;
    deliveryAt?: string;
  }): Promise<SupplyOrder> {
    const acct = await this.getAccount(input.supplierId);
    if (!acct) throw new Error(`unknown supplier ${input.supplierId}`);
    const items = input.items.map((i) => {
      const { unitPaisa, tier } = bulkUnitPricePaisa(
        input.baseUnitPaisa[i.productId] ?? 0,
        i.quantity,
        input.tiers ?? [],
      );
      return { productId: i.productId, quantity: i.quantity, unitPaisa, tier };
    });
    const grossPaisa = items.reduce((a, i) => a + i.unitPaisa * i.quantity, 0);
    const commissionPaisa = commissionOn(grossPaisa, acct.commissionPct);
    const netPaisa = netOn(grossPaisa, commissionPaisa, 0);
    const order: SupplyOrder = {
      id: crypto.randomUUID(),
      supplierId: input.supplierId,
      storeId: input.storeId,
      status: 'CREATED',
      items,
      tier: items[0]?.tier ?? 'base',
      grossPaisa,
      commissionPaisa,
      netPaisa,
      createdAt: new Date().toISOString(),
      deliveryAt: input.deliveryAt,
    };
    await this._writeOrder(order);
    return order;
  }

  async getSupplyOrder(id: string): Promise<SupplyOrder | null> {
    const raw = await this.kv.get(ORDER_KEY(id));
    return raw ? (JSON.parse(raw) as SupplyOrder) : null;
  }

  async listSupplyOrders(supplierId: string): Promise<SupplyOrder[]> {
    const ids = await this._idList(SUPPLIER_ORDERS(supplierId));
    const out: SupplyOrder[] = [];
    for (const id of ids) {
      const o = await this.getSupplyOrder(id);
      if (o) out.push(o);
    }
    return out;
  }

  /** Supplier accepts/rejects; fulfillment happens after delivery. */
  async transitionOrder(
    id: string,
    to: 'ACCEPTED' | 'REJECTED' | 'FULFILLED',
  ): Promise<SupplyOrder | null> {
    const o = await this.getSupplyOrder(id);
    if (!o) return null;
    if (to === 'ACCEPTED' && o.status !== 'CREATED') throw new Error('only CREATED can accept');
    if (to === 'REJECTED' && o.status !== 'CREATED') throw new Error('only CREATED can reject');
    if (to === 'FULFILLED' && o.status !== 'ACCEPTED') throw new Error('only ACCEPTED can fulfill');
    o.status = to;
    if (to === 'FULFILLED') o.fulfilledAt = new Date().toISOString();
    await this._writeOrder(o);
    return o;
  }

  // ---------- settlements ----------

  /** Build a PENDING statement from fulfilled orders in the cycle window. */
  async generateStatement(
    supplierId: string,
    opts: { cycle?: 'weekly' | 'fortnightly'; at?: string },
  ): Promise<SettlementStatement | null> {
    const acct = await this.getAccount(supplierId);
    if (!acct) return null;
    const cycle = opts.cycle ?? acct.payoutCycle;
    const { start, end } = cycleWindow(opts.at ?? new Date().toISOString(), cycle);
    const orders = await this.listSupplyOrders(supplierId);
    const inCycle = orders.filter(
      (o) =>
        o.status === 'FULFILLED' &&
        o.fulfilledAt != null &&
        o.fulfilledAt >= start &&
        o.fulfilledAt < end,
    );
    if (inCycle.length === 0) return null;
    const lines: SettlementLine[] = inCycle.map((o) => ({
      orderId: o.id,
      grossPaisa: o.grossPaisa,
      commissionPaisa: o.commissionPaisa,
      deductionsPaisa: acct.perOrderDeductionPaisa,
      netPaisa: netOn(o.grossPaisa, o.commissionPaisa, acct.perOrderDeductionPaisa),
    }));
    const statement: SettlementStatement = {
      id: crypto.randomUUID(),
      supplierId,
      cycleStart: start,
      cycleEnd: end,
      lines,
      grossPaisa: lines.reduce((a, l) => a + l.grossPaisa, 0),
      commissionPaisa: lines.reduce((a, l) => a + l.commissionPaisa, 0),
      deductionsPaisa: lines.reduce((a, l) => a + l.deductionsPaisa, 0),
      netPaisa: lines.reduce((a, l) => a + l.netPaisa, 0),
      status: 'PENDING',
    };
    await this.kv.set(SETTLEMENT_KEY(statement.id), JSON.stringify(statement));
    await this._indexAdd(SUPPLIER_SETTLEMENTS(supplierId), statement.id);
    return statement;
  }

  async getStatement(id: string): Promise<SettlementStatement | null> {
    const raw = await this.kv.get(SETTLEMENT_KEY(id));
    return raw ? (JSON.parse(raw) as SettlementStatement) : null;
  }

  async listStatements(supplierId: string): Promise<SettlementStatement[]> {
    const ids = await this._idList(SUPPLIER_SETTLEMENTS(supplierId));
    const out: SettlementStatement[] = [];
    for (const id of ids) {
      const s = await this.getStatement(id);
      if (s) out.push(s);
    }
    return out;
  }

  /** Finance payout: mark PAID (idempotent). */
  async markPaid(statementId: string): Promise<SettlementStatement | null> {
    const s = await this.getStatement(statementId);
    if (!s) return null;
    s.status = 'PAID';
    s.paidAt = new Date().toISOString();
    await this.kv.set(SETTLEMENT_KEY(statementId), JSON.stringify(s));
    return s;
  }

  // ---------- internals ----------

  private async _writeOrder(o: SupplyOrder): Promise<void> {
    await this.kv.set(ORDER_KEY(o.id), JSON.stringify(o));
    await this._indexAdd(SUPPLIER_ORDERS(o.supplierId), o.id);
  }

  private async _idList(key: string): Promise<string[]> {
    const raw = await this.kv.get(key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  }

  private async _indexAdd(key: string, id: string): Promise<void> {
    const raw = await this.kv.get(key);
    const ids = raw ? ((JSON.parse(raw) as string[]) ?? []) : [];
    if (!ids.includes(id)) {
      ids.push(id);
      await this.kv.set(key, JSON.stringify(ids));
    }
  }
}

/** In-memory KV for tests/dev. */
export function memSupplierKv(): SupplierKv {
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

export { supplierRoutes } from './routes.js';
export type { SupplierRouteDeps } from './routes.js';
