/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Deterministic mock dataset for UI/UX dev mode (DATA_SOURCE=mock).
 * One coherent dataset; every UI metric derives from it.
 * NOT for production builds. Easy to delete: remove apps/dark-store-mobile/src/mock and the DATA_SOURCE gate in App.tsx.
 */

const SEED = 'faltu-demo-v1';
const STORE_ID = '22222222-2222-4222-8222-222222222222';
const STORE_NAME = 'Faltu Demo Store';
const STORE_LOCATION = 'Gurgaon Sector 29';
const INITIAL_NOW = Date.now();
let activeNow = INITIAL_NOW;

function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedFrom(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
let rand = mulberry32(seedFrom(SEED));
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const rint = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const CATALOG: { name: string; brand?: string; cat: string; price: number; mrp?: number; stock: number; unit: string; pack: string; barcode: string }[] = [
  { name: 'Amul Butter 100g', brand: 'Amul', cat: 'Dairy', price: 5600, mrp: 6200, stock: 0, unit: 'g', pack: '100 g', barcode: '8901030500015' },
  { name: 'Amul Milk 1L', brand: 'Amul', cat: 'Dairy', price: 6600, stock: 42, unit: 'ml', pack: '1 L', barcode: '8901262012035' },
  { name: 'Aashirvaad Atta 5kg', brand: 'Aashirvaad', cat: 'Staples', price: 24500, stock: 18, unit: 'g', pack: '5 kg', barcode: '8901526011390' },
  { name: 'Fortune Mustard Oil 1L', brand: 'Fortune', cat: 'Staples', price: 17800, mrp: 19500, stock: 25, unit: 'ml', pack: '1 L', barcode: '8901725134210' },
  { name: 'Tata Salt 1kg', brand: 'Tata', cat: 'Staples', price: 2800, stock: 60, unit: 'g', pack: '1 kg', barcode: '8901491101837' },
  { name: 'India Gate Basmati 5kg', brand: 'India Gate', cat: 'Staples', price: 64900, stock: 9, unit: 'g', pack: '5 kg', barcode: '8904004407739' },
  { name: 'Tata Tea 250g', brand: 'Tata', cat: 'Beverages', price: 13200, stock: 30, unit: 'g', pack: '250 g', barcode: '8901058851780' },
  { name: 'Maggi Noodles 70g', brand: 'Nestle', cat: 'Instant', price: 1400, stock: 120, unit: 'g', pack: '70 g', barcode: '8901058001494' },
  { name: 'Parle-G Biscuits 100g', brand: 'Parle', cat: 'Snacks', price: 1000, stock: 80, unit: 'g', pack: '100 g', barcode: '8901207100012' },
  { name: 'Surf Excel 1kg', brand: 'HUL', cat: 'Homecare', price: 24500, stock: 14, unit: 'g', pack: '1 kg', barcode: '8901030042078' },
  { name: 'Colgate Strong 150g', brand: 'Colgate', cat: 'Personal', price: 9900, mrp: 12000, stock: 22, unit: 'g', pack: '150 g', barcode: '8901023017883' },
  { name: 'Dabur Honey 500g', brand: 'Dabur', cat: 'Health', price: 24900, stock: 11, unit: 'g', pack: '500 g', barcode: '8901207011043' },
  { name: 'Britannia Bread 400g', brand: 'Britannia', cat: 'Bakery', price: 4500, stock: 70, unit: 'g', pack: '400 g', barcode: '8901058003403' },
  { name: 'Onion 1kg', cat: 'Produce', price: 3900, stock: 200, unit: 'g', pack: '1 kg', barcode: '8901030000010' },
  { name: 'Potato 1kg', cat: 'Produce', price: 2900, stock: 180, unit: 'g', pack: '1 kg', barcode: '8901030000027' },
  { name: 'Tomato 1kg', cat: 'Produce', price: 4500, stock: 95, unit: 'g', pack: '1 kg', barcode: '8901030000034' },
  { name: 'Curd 400g', brand: 'Amul', cat: 'Dairy', price: 4500, stock: 28, unit: 'g', pack: '400 g', barcode: '8901262012042' },
  { name: 'Pouch Paneer 200g', brand: 'Amul', cat: 'Dairy', price: 9200, stock: 6, unit: 'g', pack: '200 g', barcode: '8901262012059' },
];

const PRODUCTS = CATALOG.map((p, i) => ({
  id: `mock-p-${i + 1}`,
  storeId: STORE_ID,
  name: p.name,
  description: null,
  pricePaisa: p.price,
  category: p.cat,
  available: p.stock,
  brand: p.brand ?? null,
  packSize: p.pack,
  unit: p.unit,
  mrpPaisa: p.mrp ?? null,
  barcode: p.barcode,
  location: pick(['A1', 'A2', 'B1', 'B3', 'C2', 'D1']),
  ordersCount: rint(10, 900),
  veg: true,
}));

export const STORE = {
  id: STORE_ID,
  name: STORE_NAME,
  location: STORE_LOCATION,
  cuisine: null,
  imageUrl: null,
  createdAt: new Date(INITIAL_NOW - 90 * 86400000).toISOString(),
  updatedAt: new Date(INITIAL_NOW).toISOString(),
  isOpen: true,
  intakeMode: 'OPEN',
  intakeResumeAt: null,
  rating: { average: 4.4, count: 812 },
  etaMinutes: 10,
  openNow: true,
  openLocal: '07:00',
  closeLocal: '23:30',
  timezone: 'Asia/Kolkata',
  deliveryFeePaisa: 2900,
  freeDeliveryAbovePaisa: 19900,
};

export type MockOrderStatus = 'PAYMENT_CONFIRMED' | 'STORE_ACCEPTED' | 'PICKING' | 'PACKING' | 'PACKED' | 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';

/**
 * Canonical order graph — mirrors packages/modules/order/src/state-machine.ts.
 * The mock must never invent a transition the server would reject (409).
 */
const TRANSITIONS: Record<string, string[]> = {
  CREATED: ['PENDING_PAYMENT', 'CANCELLED'],
  PENDING_PAYMENT: ['PAYMENT_CONFIRMED', 'CANCELLED'],
  PAYMENT_CONFIRMED: ['STORE_ACCEPTED', 'CANCELLED'],
  STORE_ACCEPTED: ['PICKING', 'CANCELLED'],
  PICKING: ['PACKING', 'PACKED', 'CANCELLED'],
  PACKING: ['PACKED', 'CANCELLED'],
  PACKED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['DELIVERED', 'FAILED_DELIVERY'],
  FAILED_DELIVERY: ['RE_ATTEMPT', 'RETURNED'],
  RE_ATTEMPT: ['IN_TRANSIT', 'RETURNED'],
  RETURNED: ['SETTLEMENT_PENDING'],
  CANCELLED: ['REFUNDED'],
  REFUNDED: ['SETTLEMENT_PENDING'],
  SETTLEMENT_PENDING: ['SETTLED'],
  SETTLED: [],
  DELIVERED: ['RETURN_REQUESTED'],
  RETURN_REQUESTED: ['RETURNED', 'REJECTED', 'DELIVERED'],
  REJECTED: [],
};

export function canTransition(from: string, to: string): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Shortest legal CREATED → status chain (BFS over the canonical graph). */
export function statusPath(to: string): string[] {
  if (to === 'CREATED') return ['CREATED'];
  const prev = new Map<string, string>();
  const seen = new Set(['CREATED']);
  const queue = ['CREATED'];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    if (cur === to) break;
    for (const next of TRANSITIONS[cur] ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      prev.set(next, cur);
      queue.push(next);
    }
  }
  if (!seen.has(to)) return [];
  const path = [to];
  let cur = to;
  while (prev.has(cur)) {
    cur = prev.get(cur) as string;
    path.unshift(cur);
  }
  return path;
}

/** City fee rules — mirror DEFAULT_CITIES.gurgaon + applyDeliveryFee (order module). */
const DELIVERY_FEE_PAISA = 2900;
const FREE_DELIVERY_ABOVE_PAISA = 19900;

/** Real Order.totalPaisa = subtotal + delivery fee (free above the threshold). */
export function orderTotalPaisa(subtotalPaisa: number): number {
  const fee = subtotalPaisa >= FREE_DELIVERY_ABOVE_PAISA ? 0 : DELIVERY_FEE_PAISA;
  return subtotalPaisa + fee;
}

interface MockOrder {
  id: string;
  userId: string;
  storeId: string;
  status: MockOrderStatus;
  totalPaisa: number;
  createdAt: string;
  updatedAt?: string;
  items: { productId: string; quantity: number; unitPricePaisa: number; name: string; substituteOfProductId?: string | null }[];
  customerName: string;
  payment: 'PAID' | 'COD' | 'PENDING' | 'FAILED';
  dueAt?: string;
  unread?: boolean;
}

function minutesAgo(min: number): string {
  return new Date(activeNow - min * 60000).toISOString();
}

function randomPastMinutes(maxMin: number): number {
  return rint(0, maxMin);
}

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter.toString().padStart(4, '0')}`;
}

function buildOrder(status: MockOrderStatus, ageMin: number, itemCount: number, opts?: { forceLate?: boolean }): MockOrder {
  // Varied grocery mix — not every order is Amul Butter. Cycle through catalogue to guarantee variety.
  const seen = new Set<string>();
  const items: MockOrder['items'] = [];
  for (let i = 0; i < itemCount; i++) {
    let p = pick(PRODUCTS);
    let guard = 0;
    while (seen.has(p.id) && guard++ < 8) p = pick(PRODUCTS);
    seen.add(p.id);
    const q = rint(1, 3);
    items.push({ productId: p.id, quantity: q, unitPricePaisa: p.pricePaisa, name: p.name });
  }
  const total = orderTotalPaisa(items.reduce((s, it) => s + it.quantity * it.unitPricePaisa, 0));
  const customer = pick(['Rahul Sharma', 'Priya Kumar', 'Amit Verma', 'Neha Singh', 'Vikram Patel', 'Sunita Devi', 'Arjun Mehta']);
  const payment: MockOrder['payment'] = status === 'DELIVERED' ? 'PAID' : status === 'CANCELLED' ? 'FAILED' : pick(['PAID', 'COD', 'PENDING']);
  const id = nextId('o');
  // Due time: store SLA is 10 min. An order is genuinely late only when createdAt is older than dueAt.
  const dueAt = (status === 'PAYMENT_CONFIRMED' || status === 'STORE_ACCEPTED')
    ? new Date(activeNow - ageMin * 60000 + 10 * 60000).toISOString()
    : undefined;
  return {
    id,
    userId: `mock-u-${id}`,
    storeId: STORE_ID,
    status,
    totalPaisa: total,
    createdAt: minutesAgo(ageMin),
    updatedAt: minutesAgo(Math.max(0, ageMin - rint(0, Math.max(1, Math.floor(ageMin / 2))))),
    items,
    customerName: customer,
    payment,
    dueAt,
  };
}

function buildTodayOrders(): MockOrder[] {
  const out: MockOrder[] = [];
  const todayMins = 14 * 60; // all day so far
  for (let i = 0; i < 18; i++) {
    out.push(buildOrder('DELIVERED', randomPastMinutes(todayMins), rint(1, 5)));
  }
  for (let i = 0; i < 2; i++) {
    out.push(buildOrder('CANCELLED', randomPastMinutes(todayMins), rint(1, 3)));
  }
  return out;
}

function buildActiveOrders(): MockOrder[] {
  const out: MockOrder[] = [];
  // Recent active orders — within SLA window, no false "10d late" labels.
  for (let i = 0; i < 6; i++) out.push(buildOrder('PAYMENT_CONFIRMED', rint(1, 8), rint(2, 4)));
  for (let i = 0; i < 4; i++) out.push(buildOrder('STORE_ACCEPTED', rint(2, 10), rint(1, 3)));
  for (let i = 0; i < 3; i++) out.push(buildOrder('PICKING', rint(2, 8), rint(1, 3)));
  for (let i = 0; i < 2; i++) out.push(buildOrder('PACKING', rint(1, 5), rint(1, 2)));
  for (let i = 0; i < 2; i++) out.push(buildOrder('PACKED', rint(1, 4), rint(1, 2)));
  for (let i = 0; i < 4; i++) out.push(buildOrder('ASSIGNED', rint(3, 12), rint(1, 3)));
  // Two genuinely-late unaccepted orders — only these should show "Xm late", not "10d late".
  out.push(buildOrder('PAYMENT_CONFIRMED', 25, 2));
  out.push(buildOrder('PAYMENT_CONFIRMED', 18, 3));
  return out;
}

export interface MockDay {
  store: typeof STORE;
  products: typeof PRODUCTS;
  inventory: { storeId: string; productId: string; available: number; reserved: number; consumed: number }[];
  orders: MockOrder[];
  notifications: { id: string; userId: string; type: string; title: string; body: string; data: any; createdAt: string; read: boolean }[];
  adjustments: { id: string; storeId: string; productId: string; fromQty: number; toQty: number; delta: number; createdAt: string }[];
}

export function buildMockDay(options: { now?: number; seed?: string } = {}): MockDay {
  activeNow = options.now ?? Date.now();
  rand = mulberry32(seedFrom(options.seed ?? SEED));
  counter = 0;
  const orders = [...buildTodayOrders(), ...buildActiveOrders()];
  const inventory = PRODUCTS.map((p) => ({
    storeId: STORE_ID,
    productId: p.id,
    available: p.available,
    reserved: rint(0, 3),
    consumed: rint(0, 4),
  }));
  const adjustments = PRODUCTS.filter((p) => (p.available ?? 0) <= 5).slice(0, 2).map((p, i) => ({
    id: `adj-${i + 1}`,
    storeId: STORE_ID,
    productId: p.id,
    fromQty: (p.available ?? 0) + rint(1, 3),
    toQty: p.available ?? 0,
    delta: -rint(1, 3),
    createdAt: minutesAgo(rint(10, 90)),
  }));
  const notifications = [
    { id: nextId('n'), userId: 'mock-user', type: 'order_new', title: 'New order received', body: 'Amul Butter 100g ×1', data: {}, createdAt: minutesAgo(3), read: false },
    { id: nextId('n'), userId: 'mock-user', type: 'stock_low', title: 'Low stock', body: 'Pouch Paneer 200g has 6 left', data: {}, createdAt: minutesAgo(25), read: false },
    { id: nextId('n'), userId: 'mock-user', type: 'system', title: 'Payout settled', body: '₹4,820 settled to bank', data: {}, createdAt: minutesAgo(60), read: true },
  ];
  return {
    store: {
      ...STORE,
      createdAt: new Date(activeNow - 90 * 86400000).toISOString(),
      updatedAt: new Date(activeNow).toISOString(),
    },
    products: PRODUCTS.map((p) => ({ ...p })), inventory, orders, notifications, adjustments,
  };
}

export type ScenarioKey = 'normal' | 'quiet' | 'busy' | 'high-pressure' | 'no-orders-today' | 'offline' | 'error';

export function scenarioData(base: MockDay, key: ScenarioKey): MockDay {
  if (key === 'busy' || key === 'high-pressure') {
    activeNow = Date.parse(base.store.updatedAt) || Date.now();
    rand = mulberry32(seedFrom(`${SEED}:${key}`));
    counter = base.orders.length;
  }
  if (key === 'quiet') {
    return { ...base, orders: base.orders.filter((o) => o.status === 'DELIVERED' || o.status === 'CANCELLED') };
  }
  if (key === 'busy') {
    const extra = Array.from({ length: 18 }, () => buildOrder(pick(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING']), rint(1, 20), rint(1, 4)));
    return { ...base, orders: [...base.orders, ...extra] };
  }
  if (key === 'high-pressure') {
    const extra = [
      ...Array.from({ length: 10 }, () => buildOrder('PAYMENT_CONFIRMED', rint(1, 8), rint(1, 4))),
      ...Array.from({ length: 4 }, () => buildOrder('STORE_ACCEPTED', rint(1, 8), rint(1, 4))),
      ...Array.from({ length: 3 }, () => buildOrder('PICKING', rint(1, 8), rint(1, 4))),
    ];
    const neg = base.inventory.map((i) => ({ ...i, available: i.available > 5 ? 0 : i.available }));
    return { ...base, orders: [...base.orders, ...extra], inventory: neg, products: base.products.map((p, i) => ({ ...p, available: neg[i].available })) };
  }
  if (key === 'no-orders-today') {
    // ponytail: full zero-state — distinct from 'quiet' (which keeps delivered/cancelled)
    return { ...base, orders: [] };
  }
  if (key === 'offline') {
    return base;
  }
  if (key === 'error') {
    return base;
  }
  return base;
}
