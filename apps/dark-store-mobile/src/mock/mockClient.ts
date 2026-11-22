/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Mock repository implementing the FaltuApiClient surface App.tsx uses.
 * Deterministic: builds once per scenario from mockData; mutations persist
 * in-memory for the session. NO real backend calls.
 */
import type {
  AuthUser,
  DispatchQueueItem,
  FaltuApiClient,
  InventoryLevel,
  Notification,
  Order,
  OrderTimeline,
  RiderLoad,
  Store,
  StoreProduct,
  StoreReport,
} from '@faltu/api-client';
import { buildMockDay, canTransition, orderTotalPaisa, scenarioData, statusPath, type MockDay, type ScenarioKey } from './mockData';

const STORE_ID = '22222222-2222-4222-8222-222222222222';

function assertDemoStore(storeId: string): void {
  if (storeId !== STORE_ID) throw new Error('Mock client only supports the seeded demo store.');
}

function toOrder(o: any): Order {
  return {
    id: o.id,
    userId: o.userId,
    storeId: o.storeId,
    status: o.status as any,
    totalPaisa: o.totalPaisa,
    items: o.items.map((it: any) => ({
      productId: it.productId,
      quantity: it.quantity,
      unitPricePaisa: it.unitPricePaisa,
      name: it.name,
      substituteOfProductId: it.substituteOfProductId ?? null,
    })),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    customerName: o.customerName,
    paymentStatus: o.payment,
  };
}

export function makeMockClient(scenario: ScenarioKey) {
  const base = buildMockDay();
  const day = scenarioData(base, scenario);
  // ponytail: offline/error share one failure path — load() throws, Home shows degraded banner.
  const failing = scenario === 'offline' || scenario === 'error';
  const state = {
    store: { ...day.store } as any,
    products: day.products.map((p) => ({ ...p })),
    inventory: day.inventory.map((i) => ({ ...i })),
    orders: day.orders.map((o) => ({ ...o, items: o.items.map((it) => ({ ...it })) })),
    notifications: day.notifications.map((n) => ({ ...n })),
    adjustments: day.adjustments.map((a) => ({ ...a })),
    me: { sub: 'mock-partner-1', role: 'partner', storeId: STORE_ID, name: 'Demo Partner', email: 'demo@faltu.app' } as { sub: string; role: string; storeId: string; name?: string; email?: string },
    notifPrefs: { push: true, sms: true, email: true, quietStart: null as string | null, quietEnd: null as string | null },
  };

  const adjustOrder = (id: string, fn: (o: any) => void) => {
    const o = state.orders.find((x) => x.id === id);
    if (o) {
      fn(o);
      o.updatedAt = new Date().toISOString();
    }
    return o ? toOrder(o) : null;
  };
  const refreshStore = () => ({ ...state.store });

  const client = {
    async me() {
      // AuthUser is flat ({ sub, role, storeId }) — not wrapped in { user }.
      return { ...state.me } satisfies AuthUser;
    },
    async updateMe(input: { name?: string; email?: string }) {
      if (input.name !== undefined) state.me.name = input.name.trim() || undefined;
      if (input.email !== undefined) state.me.email = input.email.trim().toLowerCase() || undefined;
      return { ...state.me };
    },
    async getNotificationPreferences() {
      return { ...state.notifPrefs };
    },
    async updateNotificationPreferences(prefs: { channels?: { push?: boolean; sms?: boolean; email?: boolean }; quietStart?: string | null; quietEnd?: string | null }) {
      if (prefs.channels) Object.assign(state.notifPrefs, prefs.channels);
      if (prefs.quietStart !== undefined) state.notifPrefs.quietStart = prefs.quietStart;
      if (prefs.quietEnd !== undefined) state.notifPrefs.quietEnd = prefs.quietEnd;
      return { ...state.notifPrefs };
    },
    async listMyStores() {
      return { stores: [{ id: STORE_ID, name: state.store.name }] };
    },
    async getStoreReport(storeId: string, days = 7): Promise<StoreReport> {
      assertDemoStore(storeId);
      const now = Date.now();
      const midnight = new Date(now);
      midnight.setHours(0, 0, 0, 0);
      const today = state.orders.filter((order) => {
        const createdAt = Date.parse(order.createdAt);
        return createdAt >= midnight.getTime() && createdAt <= now;
      });
      const statusCounts = new Map<string, { count: number; totalPaisa: number }>();
      for (const order of today) {
        const status = String(order.status);
        const existing = statusCounts.get(status) ?? { count: 0, totalPaisa: 0 };
        existing.count += 1;
        existing.totalPaisa += Number(order.totalPaisa) || 0;
        statusCounts.set(status, existing);
      }
      const groups = [...statusCounts.entries()].map(([status, value]) => ({ status, ...value }));
      const openStatuses = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'];
      const revenueGroups = groups.filter((group) => !['CANCELLED', 'REFUNDED', 'REJECTED'].includes(group.status));
      const revenuePaisa = revenueGroups.reduce((sum, group) => sum + group.totalPaisa, 0);
      const revenueOrders = revenueGroups.reduce((sum, group) => sum + group.count, 0);
      const count = (statuses: string[]) => groups
        .filter((group) => statuses.includes(group.status))
        .reduce((sum, group) => sum + group.count, 0);
      const todayOps = {
        total: today.length,
        open: count(openStatuses),
        unaccepted: count(['PAYMENT_CONFIRMED']),
        preparing: count(['STORE_ACCEPTED', 'PICKING', 'PACKING']),
        readyToDispatch: count(['PACKED']),
        inDelivery: count(['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']),
        delivered: count(['DELIVERED']),
        cancelled: count(['CANCELLED']),
        revenuePaisa,
        avgOrderPaisa: revenueOrders > 0 ? Math.round(revenuePaisa / revenueOrders) : 0,
      };
      return {
        storeId,
        windowDays: days,
        today: { salesPaisa: revenuePaisa, orders: revenueOrders, cancelled: count(['CANCELLED', 'REFUNDED', 'REJECTED']) },
        window: { salesPaisa: 0, orders: 0, cancelled: 0 },
        prevWindow: { salesPaisa: 0, orders: 0 },
        byHour: Array.from({ length: 24 }, () => 0),
        byDay: Array.from({ length: days }, () => 0),
        prevByDay: Array.from({ length: days }, () => 0),
        todayOps,
      };
    },
    async getStore(storeId: string) {
      assertDemoStore(storeId);
      return refreshStore() as any;
    },
    async setStoreOpen(storeId: string, isOpen: boolean) {
      assertDemoStore(storeId);
      state.store = { ...state.store, isOpen };
      return refreshStore() as any;
    },
    async setStoreIntake(storeId: string, mode: string, resumeAt?: string | null) {
      assertDemoStore(storeId);
      state.store = { ...state.store, intakeMode: mode, intakeResumeAt: resumeAt ?? null, isOpen: mode === 'OPEN' };
      return refreshStore() as any;
    },
    async listOrders() {
      return state.orders.map(toOrder);
    },
    async listStoreOrderPage(opts?: { limit?: number; cursor?: string }) {
      const sorted = state.orders
        .map(toOrder)
        .sort((a, b) =>
          String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) ||
          String(b.id).localeCompare(String(a.id)),
        );
      const start = opts?.cursor
        ? sorted.findIndex((order) => String(order.id) === opts.cursor) + 1
        : 0;
      if (opts?.cursor && start === 0) throw new Error('Order cursor not found — refresh the queue');
      const limit = Math.min(200, Math.max(1, Math.floor(Number(opts?.limit ?? 200)) || 200));
      const items = sorted.slice(start, start + limit);
      const hasMore = start + items.length < sorted.length;
      return {
        items,
        nextCursor: hasMore ? String(items[items.length - 1]?.id ?? '') || null : null,
        hasMore,
      };
    },
    async getOrderTimeline(id: string): Promise<OrderTimeline> {
      const o = state.orders.find((x) => x.id === id);
      if (!o) throw new Error('not found');
      // OrderEvent audit semantics: only legal edges from the canonical graph.
      const path = statusPath(o.status);
      const start = Date.parse(o.createdAt);
      const end = Math.max(start, Date.parse(o.updatedAt ?? o.createdAt));
      const events = path.slice(1).map((to, i) => ({
        id: `e${i + 1}`,
        fromStatus: path[i] as string,
        toStatus: to,
        actorId: 'mock',
        createdAt: new Date(start + Math.round(((end - start) * (i + 1)) / path.length)).toISOString(),
      }));
      return {
        orderId: o.id,
        status: o.status,
        storeId: o.storeId,
        buyerId: o.userId,
        totalPaisa: o.totalPaisa,
        updatedAt: o.updatedAt ?? o.createdAt,
        events,
        actions: { canCancel: canTransition(o.status, 'CANCELLED'), canReturn: false, canCompleteReturn: false, canSettle: false, canRate: false, canDeleteRating: false, canEditRating: false, canEditNote: false, canAddTip: false },
      } as any;
    },
    async getOrderPicklist(orderId: string) {
      const o = state.orders.find((x) => x.id === orderId);
      if (!o) throw new Error('order not found');
      return {
        orderId,
        storeId: STORE_ID,
        status: o?.status ?? 'PACKING',
        items: (o?.items ?? []).map((it, i) => ({ id: `pl-${i}`, productId: it.productId, quantity: it.quantity, pickedQty: (it as any).pickedQty ?? 0, picked: ((it as any).pickedQty ?? 0) > 0 })),
      } as any;
    },
    async setPickItemPickedQty(orderId: string, productId: string, pickedQty: number) {
      const order = state.orders.find((x) => x.id === orderId);
      if (!order) throw new Error('order not found');
      if (order.status !== 'PICKING') throw new Error('picklist updates require PICKING status');
      const it = order.items.find((x) => x.productId === productId) as any;
      if (!it) throw new Error('picklist item not found');
      if (!Number.isInteger(pickedQty) || pickedQty < 0 || pickedQty > it.quantity) {
        throw new Error('invalid picked quantity');
      }
      it.pickedQty = pickedQty;
      return { ok: true } as any;
    },
    async transitionOrderStatus(id: string, status: string) {
      const current = state.orders.find((x) => x.id === id);
      if (!current) throw new Error('order not found');
      // Server guards the same edge (order module canTransition → 409).
      if (!canTransition(current.status, status)) {
        throw new Error(`illegal transition ${current.status} → ${status}`);
      }
      const updated = adjustOrder(id, (o) => {
        o.status = status as any;
      });
      if (!updated) throw new Error('order not found');
      return updated;
    },
    async suggestSubstituteCandidates(orderId: string, productId: string) {
      const order = state.orders.find((x) => x.id === orderId);
      if (!order) throw new Error('order not found');
      if (order.status !== 'PICKING') throw new Error('substitution allowed only while PICKING');
      const item = order.items.find((x) => x.productId === productId);
      if (!item) throw new Error('order item not found');
      if (item.substituteOfProductId) throw new Error('item already substituted');

      const original = state.products.find((x) => x.id === productId);
      if (!original) throw new Error('original product not found');
      const maxPricePaisa = Math.floor(original.pricePaisa * 1.3);
      return state.products
        .filter((candidate) =>
          candidate.id !== productId
          && candidate.category === original.category
          && candidate.pricePaisa <= maxPricePaisa,
        )
        .sort((a, b) => Math.abs(a.pricePaisa - original.pricePaisa) - Math.abs(b.pricePaisa - original.pricePaisa))
        .slice(0, 3)
        .map((candidate) => ({
          productId: candidate.id,
          name: candidate.name,
          category: candidate.category ?? null,
          pricePaisa: candidate.pricePaisa,
          acceptanceRate: 0.9,
          score: 0.9,
        }));
    },
    async substituteOrderItem(orderId: string, body: any) {
      const order = state.orders.find((x) => x.id === orderId);
      if (!order) throw new Error('order not found');
      if (order.status !== 'PICKING') throw new Error('substitution allowed only while PICKING');

      const item = order.items.find((x) => x.productId === body.productId);
      if (!item) throw new Error('order item not found');
      if (item.substituteOfProductId) throw new Error('item already substituted');

      const original = state.products.find((x) => x.id === body.productId);
      const substitute = state.products.find((x) => x.id === body.substituteProductId);
      if (!original || !substitute) throw new Error('product not found');
      if (original.category !== substitute.category) throw new Error('substitute must be in the same category');
      const maxPricePaisa = Math.floor(original.pricePaisa * 1.3);
      if (substitute.pricePaisa > maxPricePaisa) throw new Error('substitute too expensive');

      adjustOrder(orderId, (o) => {
        const line = o.items.find((x: any) => x.productId === body.productId);
        if (!line) return;
        line.productId = substitute.id;
        line.substituteOfProductId = body.productId;
        line.name = substitute.name;
        line.unitPricePaisa = substitute.pricePaisa;
        o.totalPaisa = orderTotalPaisa(o.items.reduce((sum: number, x: any) => sum + x.quantity * (x.unitPricePaisa ?? 0), 0));
      });
      return toOrder(state.orders.find((x) => x.id === orderId));
    },
    async completeOrderReturn(_orderId: string) {
      throw new Error('Mock operation is unsupported: return completion requires the backend workflow.');
    },
    async cancelOrder(orderId: string, _opts?: any) {
      const order = state.orders.find((x) => x.id === orderId);
      if (!order) throw new Error('order not found');
      if (!canTransition(order.status, 'CANCELLED')) throw new Error(`illegal transition ${order.status} → CANCELLED`);
      return toOrder(adjustOrder(orderId, (o) => { o.status = 'CANCELLED'; }));
    },
    async listStoreInventory(storeId: string, _opts?: any): Promise<InventoryLevel[]> {
      assertDemoStore(storeId);
      return state.inventory.map((i) => ({ ...i }));
    },
    async restockInventory(storeId: string, productId: string, quantity: number) {
      assertDemoStore(storeId);
      if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('quantity must be a positive integer');
      const inv = state.inventory.find((i) => i.productId === productId);
      if (!inv) throw new Error('inventory item not found');
      if (inv) {
        inv.available += quantity;
        const p = state.products.find((x) => x.id === productId);
        if (p) p.available = inv.available;
      }
      return (inv ? { ...inv } : null) as any;
    },
    async postInventoryCount(storeId: string, lines: { productId: string; countedQty: number }[]) {
      assertDemoStore(storeId);
      for (const ln of lines) {
        if (!Number.isInteger(ln.countedQty) || ln.countedQty < 0) throw new Error('counted quantity must be a non-negative integer');
        if (!state.inventory.some((i) => i.productId === ln.productId)) throw new Error(`inventory item not found: ${ln.productId}`);
      }
      for (const ln of lines) {
        const inv = state.inventory.find((i) => i.productId === ln.productId);
        if (inv) {
          const prev = inv.available;
          inv.available = ln.countedQty;
          state.adjustments.unshift({ id: `adj-${Date.now()}`, storeId: STORE_ID, productId: ln.productId, fromQty: prev, toQty: ln.countedQty, delta: ln.countedQty - prev, createdAt: new Date().toISOString() });
          const p = state.products.find((x) => x.id === ln.productId);
          if (p) p.available = inv.available;
        }
      }
      return { counted: lines.length } as any;
    },
    async listStoreProducts(storeId: string, opts?: { q?: string; limit?: number }) {
      assertDemoStore(storeId);
      const q = (opts?.q ?? '').trim().toLowerCase();
      let rows = state.products.filter(
        (p) => !q || String(p.name).toLowerCase().includes(q) || String(p.barcode ?? '').includes(q) || String(p.brand ?? '').toLowerCase().includes(q),
      );
      if (opts?.limit) rows = rows.slice(0, opts.limit);
      return rows.map((p) => ({ ...p }));
    },
    async scanStoreBarcode(storeId: string, barcode: string) {
      assertDemoStore(storeId);
      const product = state.products.find((p) => p.barcode === barcode);
      if (!product) throw new Error('product not found');
      return product;
    },
    async listNotifications(_opts?: any) {
      return state.notifications.map((n) => ({ ...n })) as any as Notification[];
    },
    async markNotificationRead(id: string) {
      const n = state.notifications.find((x) => x.id === id);
      if (n) n.read = true;
      return n as any;
    },
    async markAllNotificationsRead() {
      state.notifications.forEach((n) => { n.read = true; });
      return { updated: state.notifications.length };
    },
    async listSupplyOrders() {
      return [] as any[];
    },
    async listSupplierStatements() {
      return [] as any[];
    },
    async listDispatchQueue() {
      return [] as DispatchQueueItem[];
    },
    async listDispatchLoads() {
      return [] as RiderLoad[];
    },
    async autoAssignDispatch() {
      throw new Error('Mock operation is unsupported: dispatch assignment requires the backend workflow.');
    },
    async assignDispatch(_orderId: string, _riderId?: string) {
      throw new Error('Mock operation is unsupported: dispatch assignment requires the backend workflow.');
    },
    async createDispatchOffers(_orderId: string, _riderId?: string) {
      throw new Error('Mock operation is unsupported: dispatch offers require the backend workflow.');
    },
    async switchStore(storeId: string) {
      assertDemoStore(storeId);
      return { token: 'mock', storeId: STORE_ID, storeName: state.store.name };
    },
  } as unknown as FaltuApiClient;

  if (failing) {
    const fail = async () => {
      throw new Error('Network request failed');
    };
    for (const k of Object.keys(client)) (client as unknown as Record<string, unknown>)[k] = fail;
  }

  return { client, day, state };
}

export type { MockDay, ScenarioKey };
