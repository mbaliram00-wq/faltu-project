/**
 * Micro-Kitchen (restaurant aggregation, Roadmap Phase 4): kitchen partners,
 * menus, routed kitchen orders, commission + prep SLA. Pure TS over a string
 * KV. Money path paisa-exact; dispatch handoff is a seam (shares rider
 * network via `onReady`).
 */

import { localMinutes } from '@faltu/utils/time';
export interface KitchenAccount {
  id: string;
  name: string;
  cuisine: string;
  status: 'active' | 'paused';
  /** platform commission % on order value */
  commissionPct: number;
  /** prep SLA minutes — from order confirmation */
  prepSlaMin: number;
  hours: { open: string; close: string }; // "HH:MM" local
  /** City slug (multi-city config) — resolves the timezone `hours` are local to. */
  citySlug?: string;
  createdAt: string;
}

export interface MenuItem {
  id: string;
  kitchenId: string;
  name: string;
  pricePaisa: number;
  veg: boolean;
  available: boolean;
  prepMinutes: number;
}

export interface KitchenOrder {
  id: string;
  kitchenId: string;
  buyerOrderId: string;
  items: { menuItemId: string; name: string; quantity: number; unitPaisa: number; prepMinutes: number }[];
  totalPaisa: number;
  commissionPaisa: number;
  netPaisa: number;
  status: 'ROUTED' | 'CONFIRMED' | 'REJECTED' | 'PREPARING' | 'READY' | 'PICKED_UP';
  routedAt: string;
  confirmedAt?: string;
  readyAt?: string;
  /** ready-by deadline (confirmedAt + SLA) — lateness vs this */
  dueAt?: string;
}

export interface KitchenKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const KITCHEN_KEY = (id: string) => `faltu:kitchen:${id}`;
const MENU_KEY = (id: string) => `faltu:kitchen:menu:${id}`;
const MENU_INDEX = (kitchenId: string) => `faltu:kitchen:items:${kitchenId}`;
const ORDER_KEY = (id: string) => `faltu:kitchen:order:${id}`;
const ORDER_INDEX = (kitchenId: string) => `faltu:kitchen:orders:${kitchenId}`;

/** HH:MM in-window check (kitchen hours). Close < open wraps midnight. */
export function isOpen(hours: { open: string; close: string }, nowMin: number): boolean {
  const parse = (h: string) => {
    const [hh, mm] = h.split(':').map(Number);
    return (hh ?? 0) * 60 + (mm ?? 0);
  };
  const open = parse(hours.open);
  const close = parse(hours.close);
  if (close >= open) return nowMin >= open && nowMin < close;
  return nowMin >= open || nowMin < close; // overnight e.g. 22:00–06:00
}

/** Optional service deps — city timezone resolution comes from multi-city config. */
export interface KitchenServiceDeps {
  /** City slug → IANA timezone. Null/error → UTC wall-clock fallback. */
  cityTimezone?: (slug: string) => Promise<string | null>;
}

export class KitchenService {
  private readonly kv: KitchenKv;
  private readonly deps: KitchenServiceDeps;

  constructor(kv: KitchenKv, deps: KitchenServiceDeps = {}) {
    this.kv = kv;
    this.deps = deps;
  }

  // ---------- kitchens ----------

  async registerKitchen(input: Omit<KitchenAccount, 'id' | 'createdAt'>): Promise<KitchenAccount> {
    const k: KitchenAccount = { ...input, status: input.status ?? 'active', id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    await this.kv.set(KITCHEN_KEY(k.id), JSON.stringify(k));
    return k;
  }

  async getKitchen(id: string): Promise<KitchenAccount | null> {
    const raw = await this.kv.get(KITCHEN_KEY(id));
    return raw ? (JSON.parse(raw) as KitchenAccount) : null;
  }

  // ---------- menu ----------

  async addMenuItem(input: Omit<MenuItem, 'id'>): Promise<MenuItem> {
    const item: MenuItem = { ...input, id: crypto.randomUUID() };
    await this.kv.set(MENU_KEY(item.id), JSON.stringify(item));
    await this._indexAdd(MENU_INDEX(item.kitchenId), item.id);
    return item;
  }

  async getMenuItem(id: string): Promise<MenuItem | null> {
    const raw = await this.kv.get(MENU_KEY(id));
    return raw ? (JSON.parse(raw) as MenuItem) : null;
  }

  async listMenu(kitchenId: string): Promise<MenuItem[]> {
    const ids = await this._idList(MENU_INDEX(kitchenId));
    const out: MenuItem[] = [];
    for (const id of ids) {
      const m = await this.getMenuItem(id);
      if (m) out.push(m);
    }
    return out;
  }

  async setAvailability(menuItemId: string, available: boolean): Promise<MenuItem | null> {
    const m = await this.getMenuItem(menuItemId);
    if (!m) return null;
    m.available = available;
    await this.kv.set(MENU_KEY(m.id), JSON.stringify(m));
    return m;
  }

  // ---------- kitchen orders ----------

  /** Route a buyer order to the kitchen: validates hours + stock + items. */
  async routeOrder(input: {
    kitchenId: string;
    buyerOrderId: string;
    items: { menuItemId: string; quantity: number }[];
    at?: string;
  }): Promise<KitchenOrder> {
    const kitchen = await this.getKitchen(input.kitchenId);
    if (!kitchen) throw new Error(`unknown kitchen ${input.kitchenId}`);
    if (kitchen.status !== 'active') throw new Error('kitchen paused');
    const now = new Date(input.at ?? Date.now());
    // Hours are local to the kitchen's city (multi-city config); UTC components
    // keep kitchens without a city slug on the legacy deterministic clock.
    const tz = await this.resolveTimezone(kitchen);
    const nowMin = tz ? localMinutes(now, tz) : now.getUTCHours() * 60 + now.getUTCMinutes();
    if (!isOpen(kitchen.hours, nowMin)) {
      throw new Error('kitchen closed');
    }
    const lines = [];
    for (const i of input.items) {
      const m = await this.getMenuItem(i.menuItemId);
      if (!m || !m.available) throw new Error(`unavailable: ${i.menuItemId}`);
      lines.push({
        menuItemId: m.id,
        name: m.name,
        quantity: i.quantity,
        unitPaisa: m.pricePaisa,
        prepMinutes: m.prepMinutes,
      });
    }
    const totalPaisa = lines.reduce((a, l) => a + l.unitPaisa * l.quantity, 0);
    const commissionPaisa = Math.round((totalPaisa * kitchen.commissionPct) / 100);
    const order: KitchenOrder = {
      id: crypto.randomUUID(),
      kitchenId: input.kitchenId,
      buyerOrderId: input.buyerOrderId,
      items: lines,
      totalPaisa,
      commissionPaisa,
      netPaisa: totalPaisa - commissionPaisa,
      status: 'ROUTED',
      routedAt: now.toISOString(),
    };
    await this._writeOrder(order);
    return order;
  }

  async getOrder(id: string): Promise<KitchenOrder | null> {
    const raw = await this.kv.get(ORDER_KEY(id));
    return raw ? (JSON.parse(raw) as KitchenOrder) : null;
  }

  async listOrders(kitchenId: string): Promise<KitchenOrder[]> {
    const ids = await this._idList(ORDER_INDEX(kitchenId));
    const out: KitchenOrder[] = [];
    for (const id of ids) {
      const o = await this.getOrder(id);
      if (o) out.push(o);
    }
    return out;
  }

  /**
   * Confirm (sets prep SLA deadline) / reject / start prep / mark ready.
   * READY fires `onReady` seam → dispatch picks up for rider delivery.
   */
  async transitionOrder(
    id: string,
    to: 'CONFIRMED' | 'REJECTED' | 'PREPARING' | 'READY' | 'PICKED_UP',
    opts: { onReady?: (order: KitchenOrder) => Promise<void>; at?: string } = {},
  ): Promise<KitchenOrder | null> {
    const o = await this.getOrder(id);
    if (!o) return null;
    const now = new Date(opts.at ?? Date.now()).toISOString();
    switch (to) {
      case 'CONFIRMED': {
        if (o.status !== 'ROUTED') throw new Error('only ROUTED can confirm');
        const kitchen = await this.getKitchen(o.kitchenId);
        const maxPrep = Math.max(...o.items.map((i) => i.prepMinutes));
        o.dueAt = new Date(Date.parse(now) + (kitchen?.prepSlaMin ?? maxPrep) * 60_000).toISOString();
        o.confirmedAt = now;
        break;
      }
      case 'REJECTED':
        if (o.status !== 'ROUTED') throw new Error('only ROUTED can reject');
        break;
      case 'PREPARING':
        if (o.status !== 'CONFIRMED') throw new Error('only CONFIRMED can start prep');
        break;
      case 'READY':
        if (o.status !== 'PREPARING') throw new Error('only PREPARING can go ready');
        o.readyAt = now;
        break;
      case 'PICKED_UP':
        if (o.status !== 'READY') throw new Error('only READY can be picked up');
        break;
    }
    o.status = to;
    await this._writeOrder(o);
    if (to === 'READY') {
      await opts.onReady?.(o).catch(() => {
        // dispatch handoff must not fail the kitchen state
      });
    }
    return o;
  }

  /** SLA breach check: not READY by dueAt. */
  isLate(o: KitchenOrder, atIso: string): boolean {
    if (o.status === 'READY' || o.status === 'PICKED_UP') return false;
    if (!o.dueAt) return false;
    return Date.parse(atIso) > Date.parse(o.dueAt);
  }

  // ---------- internals ----------

  /** City timezone for the kitchen's hours; null → UTC fallback at the caller. */
  private async resolveTimezone(kitchen: KitchenAccount): Promise<string | null> {
    if (!kitchen.citySlug || !this.deps.cityTimezone) return null;
    try {
      return await this.deps.cityTimezone(kitchen.citySlug);
    } catch {
      return null; // bad city config must not block order routing
    }
  }

  private async _writeOrder(o: KitchenOrder): Promise<void> {
    await this.kv.set(ORDER_KEY(o.id), JSON.stringify(o));
    await this._indexAdd(ORDER_INDEX(o.kitchenId), o.id);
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
export function memKitchenKv(): KitchenKv {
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

export { kitchenRoutes } from './routes.js';
export type { KitchenRouteDeps } from './routes.js';
