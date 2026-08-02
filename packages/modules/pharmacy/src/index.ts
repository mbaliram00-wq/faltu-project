/**
 * Pharmacy Delivery Module (Roadmap Phase 4): Rx-gated medicine orders.
 * The distinctive piece: prescription validation — Rx-required items can
 * only be sold with an APPROVED, unexpired prescription covering that item.
 * Pure TS over a string KV; money path paisa-exact.
 */

export type PharmacyAccount = {
  id: string;
  name: string;
  license: string;
  status: 'active' | 'paused';
  createdAt: string;
};

/** Rx schedule: 'H' (prescription) | 'S' (schedule H1) | 'OTC'. */
export type RxItem = {
  id: string;
  pharmacyId: string;
  name: string;
  pricePaisa: number;
  schedule: 'H' | 'S' | 'OTC';
  available: boolean;
};

export type Prescription = {
  id: string;
  userId: string;
  /** doctor issuing the Rx */
  issuedBy: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** ISO expiry (e.g. 1 year from issue) */
  expiresAt: string;
  /** item ids the Rx covers */
  coversItemIds: string[];
  /** upload/document ref (seam: storage + pharmacist review) */
  uploadRef?: string;
  createdAt: string;
};

export type PharmacyOrder = {
  id: string;
  pharmacyId: string;
  userId: string;
  items: Array<{ itemId: string; name: string; quantity: number; unitPaisa: number; schedule: string }>;
  totalPaisa: number;
  status: 'CREATED' | 'DISPENSING' | 'READY' | 'PICKED_UP' | 'REJECTED';
  /** prescriptions that passed the gate for this order */
  rxApproved: string[];
  createdAt: string;
};

export type PharmacyKv = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

const PHARM_KEY = (id: string) => `werone:rx:pharm:${id}`;
const PHARM_INDEX = 'werone:rx:pharms';
const ITEM_KEY = (id: string) => `werone:rx:item:${id}`;
const ITEM_INDEX = (pharmacyId: string) => `werone:rx:items:${pharmacyId}`;
const RX_KEY = (id: string) => `werone:rx:${id}`;
const RX_INDEX = (userId: string) => `werone:rx:user:${userId}`;
const RX_ALL = 'werone:rx:all';
const ORDER_KEY = (id: string) => `werone:rx:order:${id}`;
const ORDER_INDEX = (pharmacyId: string) => `werone:rx:orders:${pharmacyId}`;

/** Prescription is usable: APPROVED + not expired. */
export function isUsableRx(rx: Prescription, atIso: string): boolean {
  return rx.status === 'APPROVED' && Date.parse(rx.expiresAt) > Date.parse(atIso);
}

export type RxGateResult =
  | { ok: true; rxApproved: string[] }
  | { ok: false; missing: string[]; expired: string[]; rejected: string[] };

/**
 * The gate: every H/S item needs a usable Rx covering it. OTC never gated.
 */
export function gateOrder(
  items: Array<{ itemId: string; schedule: string }>,
  prescriptions: Prescription[],
  atIso: string,
): RxGateResult {
  const missing: string[] = [];
  const expired: string[] = [];
  const rejected: string[] = [];
  const rxApproved = new Set<string>();
  for (const item of items) {
    if (item.schedule === 'OTC') continue;
    const rx = prescriptions.find((p) => p.coversItemIds.includes(item.itemId));
    if (!rx) {
      missing.push(item.itemId);
    } else if (rx.status !== 'APPROVED') {
      rejected.push(item.itemId);
    } else if (!isUsableRx(rx, atIso)) {
      expired.push(item.itemId);
    } else {
      rxApproved.add(rx.id);
    }
  }
  if (missing.length > 0 || expired.length > 0 || rejected.length > 0) {
    return { ok: false, missing, expired, rejected };
  }
  return { ok: true, rxApproved: [...rxApproved] };
}

export class PharmacyService {
  private readonly kv: PharmacyKv;

  constructor(kv: PharmacyKv) {
    this.kv = kv;
  }

  // ---------- pharmacies + catalog ----------

  async registerPharmacy(input: Omit<PharmacyAccount, 'id' | 'createdAt'>): Promise<PharmacyAccount> {
    const p: PharmacyAccount = {
      ...input,
      status: input.status ?? 'active',
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(PHARM_KEY(p.id), JSON.stringify(p));
    await this._indexAdd(PHARM_INDEX, p.id);
    return p;
  }

  async listPharmacies(): Promise<PharmacyAccount[]> {
    const ids = await this._idList(PHARM_INDEX);
    const out: PharmacyAccount[] = [];
    for (const id of ids) {
      const p = await this.getPharmacy(id);
      if (p) out.push(p);
    }
    return out;
  }

  async getPharmacy(id: string): Promise<PharmacyAccount | null> {
    const raw = await this.kv.get(PHARM_KEY(id));
    return raw ? (JSON.parse(raw) as PharmacyAccount) : null;
  }

  async addItem(input: Omit<RxItem, 'id'>): Promise<RxItem> {
    const item: RxItem = { ...input, id: crypto.randomUUID() };
    await this.kv.set(ITEM_KEY(item.id), JSON.stringify(item));
    await this._indexAdd(ITEM_INDEX(item.pharmacyId), item.id);
    return item;
  }

  async getItem(id: string): Promise<RxItem | null> {
    const raw = await this.kv.get(ITEM_KEY(id));
    return raw ? (JSON.parse(raw) as RxItem) : null;
  }

  async listItems(pharmacyId: string): Promise<RxItem[]> {
    const ids = await this._idList(ITEM_INDEX(pharmacyId));
    const out: RxItem[] = [];
    for (const id of ids) {
      const m = await this.getItem(id);
      if (m) out.push(m);
    }
    return out;
  }

  // ---------- prescriptions ----------

  /** Pharmacist review outcome: APPROVED / REJECTED (seam: upload review UI). */
  async reviewPrescription(id: string, status: 'APPROVED' | 'REJECTED'): Promise<Prescription | null> {
    const rx = await this.getPrescription(id);
    if (!rx || rx.status !== 'PENDING') return null;
    rx.status = status;
    await this.kv.set(RX_KEY(id), JSON.stringify(rx));
    return rx;
  }

  async submitPrescription(input: Omit<Prescription, 'id' | 'status' | 'createdAt'>): Promise<Prescription> {
    const rx: Prescription = {
      ...input,
      id: crypto.randomUUID(),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    };
    await this.kv.set(RX_KEY(rx.id), JSON.stringify(rx));
    await this._indexAdd(RX_INDEX(rx.userId), rx.id);
    await this._indexAdd(RX_ALL, rx.id);
    return rx;
  }

  async listAllPrescriptions(): Promise<Prescription[]> {
    const ids = await this._idList(RX_ALL);
    const out: Prescription[] = [];
    for (const id of ids) {
      const rx = await this.getPrescription(id);
      if (rx) out.push(rx);
    }
    return out;
  }

  async getPrescription(id: string): Promise<Prescription | null> {
    const raw = await this.kv.get(RX_KEY(id));
    return raw ? (JSON.parse(raw) as Prescription) : null;
  }

  async listPrescriptions(userId: string): Promise<Prescription[]> {
    const ids = await this._idList(RX_INDEX(userId));
    const out: Prescription[] = [];
    for (const id of ids) {
      const rx = await this.getPrescription(id);
      if (rx) out.push(rx);
    }
    return out;
  }

  // ---------- orders ----------

  /** Create order — Rx gate blocks H/S items without usable prescriptions. */
  async createOrder(input: {
    pharmacyId: string;
    userId: string;
    items: Array<{ itemId: string; quantity: number }>;
    at?: string;
  }): Promise<PharmacyOrder> {
    const pharmacy = await this.getPharmacy(input.pharmacyId);
    if (!pharmacy) throw new Error('unknown pharmacy');
    if (pharmacy.status !== 'active') throw new Error('pharmacy paused');
    const now = input.at ?? new Date().toISOString();
    const lines = [];
    for (const i of input.items) {
      const item = await this.getItem(i.itemId);
      if (!item || !item.available) throw new Error(`unavailable: ${i.itemId}`);
      lines.push({
        itemId: item.id,
        name: item.name,
        quantity: i.quantity,
        unitPaisa: item.pricePaisa,
        schedule: item.schedule,
      });
    }
    const gate = gateOrder(lines, await this.listPrescriptions(input.userId), now);
    if (!gate.ok) {
      const err = new Error(
        `Rx gate failed: missing=${gate.missing.join(',')} expired=${gate.expired.join(',')} rejected=${gate.rejected.join(',')}`,
      ) as Error & { code: string; missing: string[]; expired: string[]; rejected: string[] };
      err.code = 'RX_GATE_BLOCKED';
      err.missing = gate.missing;
      err.expired = gate.expired;
      err.rejected = gate.rejected;
      throw err;
    }
    const totalPaisa = lines.reduce((a, l) => a + l.unitPaisa * l.quantity, 0);
    const order: PharmacyOrder = {
      id: crypto.randomUUID(),
      pharmacyId: input.pharmacyId,
      userId: input.userId,
      items: lines,
      totalPaisa,
      status: 'CREATED',
      rxApproved: gate.rxApproved,
      createdAt: now,
    };
    await this.kv.set(ORDER_KEY(order.id), JSON.stringify(order));
    await this._indexAdd(ORDER_INDEX(input.pharmacyId), order.id);
    return order;
  }

  async getOrder(id: string): Promise<PharmacyOrder | null> {
    const raw = await this.kv.get(ORDER_KEY(id));
    return raw ? (JSON.parse(raw) as PharmacyOrder) : null;
  }

  async transitionOrder(
    id: string,
    to: 'DISPENSING' | 'READY' | 'PICKED_UP' | 'REJECTED',
  ): Promise<PharmacyOrder | null> {
    const o = await this.getOrder(id);
    if (!o) return null;
    switch (to) {
      case 'DISPENSING':
        if (o.status !== 'CREATED') throw new Error('only CREATED can dispense');
        break;
      case 'READY':
        if (o.status !== 'DISPENSING') throw new Error('only DISPENSING can go ready');
        break;
      case 'PICKED_UP':
        if (o.status !== 'READY') throw new Error('only READY can be picked up');
        break;
      case 'REJECTED':
        if (o.status === 'PICKED_UP' || o.status === 'REJECTED') throw new Error('final state');
        break;
    }
    o.status = to;
    await this.kv.set(ORDER_KEY(o.id), JSON.stringify(o));
    return o;
  }

  // ---------- internals ----------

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
export function memPharmacyKv(): PharmacyKv {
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

export { pharmacyRoutes } from './routes.js';
export type { PharmacyRouteDeps } from './routes.js';
