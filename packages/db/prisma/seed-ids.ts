/**
 * Fixed seed primary keys — must be valid RFC 4122 UUID v4 (Zod `.uuid()` accepts them).
 * Keep in sync with docs/API.md examples and README curls.
 *
 * Version nibble = 4, variant nibble = 8|9|a|b.
 */
export const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  adminId: '99999999-9999-4999-8999-999999999999',
  /** Dark-store partner for demo store */
  partnerId: '88888888-8888-4888-8888-888888888888',
  pickerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  /** Pack station. Same store as picker; cannot start a pick. */
  packerId: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  riderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  /** Second demo rider for least-load auto-assign */
  rider2Id: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
  kitchenId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  managerId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  supportId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  supplierId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  storeId: '22222222-2222-4222-8222-222222222222',
  /** Amul Butter — price 4500 paisa (matches API.md examples) */
  productId: '33333333-3333-4333-8333-333333333333',
  product2Id: '44444444-4444-4444-8444-444444444444',
  /** Amul Cheese — Dairy substitute for demo (substitution smoke) */
  product3Id: '55550000-0000-4000-8000-000000000003',
  /**
   * Within the 1.3× substitute cap (butter 4500 → ≤5850); premium-but-legal demo swap.
   * shortcut: price is demo-tuned to the substitute cap, not market (real Amul
   * Cheese 200 g ≈ ₹130); seed a market-priced substitute SKU before showing
   * these prices to a buyer.
   */
  product3PricePaisa: 5000,
  product3AvailableQty: 50,
  /**
   * Pack-size variants (PRODUCT_DETAILS.md) — sibling Product rows, shared
   * variantGroupId; SKU stays productId (ADR-005). Each has its own stock slot.
   */
  variantGroups: {
    butter: 'vg-amul-butter',
    milk: 'vg-toned-milk',
    cheese: 'vg-amul-cheese',
  },
  /** Amul Butter 200 g / 500 g */
  butter200Id: '33333333-3333-4333-8333-333333333302',
  butter500Id: '33333333-3333-4333-8333-333333333303',
  butter200SlotId: '33333333-3333-4333-8333-333333334202',
  butter500SlotId: '33333333-3333-4333-8333-333333334203',
  /** Toned Milk 500 ml / 2 L */
  milk500Id: '44444444-4444-4333-8444-444444444402',
  milk2lId: '44444444-4444-4333-8444-444444444403',
  milk500SlotId: '44444444-4444-4333-8444-444444444202',
  milk2lSlotId: '44444444-4444-4333-8444-444444444203',
  /** Amul Cheese 400 g */
  cheese400Id: '55550000-0000-4000-8000-000000000004',
  cheese400SlotId: '55550000-0000-4000-8000-000000000014',
  slotAvailableId: '55555555-5555-4555-8555-555555555555',
  slotHardId: '66666666-6666-4666-8666-666666666666',
  productPricePaisa: 4500,
  /** Amul Toned Milk 1 L — ₹66/L (market MRP ₹75; the dark-store mock lists Amul Milk 1L at ₹66) */
  product2PricePaisa: 6_600,
  /** GET /inventory returns available: 42, reserved: 3 */
  availableQty: 42,
  reservedQty: 3,
  product2AvailableQty: 100,
  /** Retail-media campaign (Prisma AdCampaign) promoting Amul Butter in the demo store */
  adCampaignId: 'cccccccc-cccc-4ccc-8ccc-0000000000f1',
} as const;

/** Food Home restaurants (FOOD_HOME.md) — Store.cuisine set = food, null = grocery. */
export interface SeedRestaurant {
  id: string;
  name: string;
  cuisine: string;
  location: string;
  lat: number;
  lng: number;
  /** Redis `faltu:store:rating:{id}` aggregate ({sum, count}) — omit for NEW badge. */
  rating?: { sum: number; count: number };
  products: { id: string; slotId: string; name: string; pricePaisa: number; veg?: boolean | null }[];
}

export const RESTAURANTS: SeedRestaurant[] = [
  {
    id: '61000000-0000-4000-8000-000000000001',
    name: 'Spice Route Biryani',
    cuisine: 'Biryani',
    location: 'Gurgaon Sector 29',
    lat: 28.4621,
    lng: 77.0244,
    rating: { sum: 132, count: 30 },
    products: [
      { id: '61000000-0000-4000-8000-000000000101', slotId: '61000000-0000-4000-8000-000000000201', name: 'Chicken Biryani', pricePaisa: 26_000, veg: false },
      { id: '61000000-0000-4000-8000-000000000102', slotId: '61000000-0000-4000-8000-000000000202', name: 'Veg Biryani', pricePaisa: 21_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000103', slotId: '61000000-0000-4000-8000-000000000203', name: 'Mutton Biryani', pricePaisa: 32_000, veg: false },
      { id: '61000000-0000-4000-8000-000000000104', slotId: '61000000-0000-4000-8000-000000000204', name: 'Raita', pricePaisa: 4_000, veg: true },
    ],
  },
  {
    id: '61000000-0000-4000-8000-000000000002',
    name: 'Napoli Pizza Co',
    cuisine: 'Pizza',
    location: 'Gurgaon Sector 29',
    lat: 28.4563,
    lng: 77.0301,
    products: [
      { id: '61000000-0000-4000-8000-000000000111', slotId: '61000000-0000-4000-8000-000000000211', name: 'Margherita Pizza', pricePaisa: 19_900, veg: true },
      { id: '61000000-0000-4000-8000-000000000112', slotId: '61000000-0000-4000-8000-000000000212', name: 'Farmhouse Pizza', pricePaisa: 27_900, veg: true },
      { id: '61000000-0000-4000-8000-000000000113', slotId: '61000000-0000-4000-8000-000000000213', name: 'Garlic Bread', pricePaisa: 9_900, veg: true },
      { id: '61000000-0000-4000-8000-000000000114', slotId: '61000000-0000-4000-8000-000000000214', name: 'Choco Brownie', pricePaisa: 8_900, veg: true },
    ],
  },
  {
    id: '61000000-0000-4000-8000-000000000003',
    name: 'Dragon Wok Chinese',
    cuisine: 'Chinese',
    location: 'Gurgaon Sector 29',
    lat: 28.4588,
    lng: 77.0212,
    rating: { sum: 88, count: 20 },
    products: [
      { id: '61000000-0000-4000-8000-000000000121', slotId: '61000000-0000-4000-8000-000000000221', name: 'Veg Hakka Noodles', pricePaisa: 16_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000122', slotId: '61000000-0000-4000-8000-000000000222', name: 'Chicken Manchurian', pricePaisa: 19_000, veg: false },
      { id: '61000000-0000-4000-8000-000000000123', slotId: '61000000-0000-4000-8000-000000000223', name: 'Fried Rice', pricePaisa: 15_000 },
      { id: '61000000-0000-4000-8000-000000000124', slotId: '61000000-0000-4000-8000-000000000224', name: 'Spring Rolls', pricePaisa: 11_000, veg: true },
    ],
  },
  {
    id: '61000000-0000-4000-8000-000000000004',
    name: 'Dosa Junction',
    cuisine: 'South Indian',
    location: 'Gurgaon Sector 29',
    lat: 28.4634,
    lng: 77.0288,
    rating: { sum: 117, count: 25 },
    products: [
      { id: '61000000-0000-4000-8000-000000000131', slotId: '61000000-0000-4000-8000-000000000231', name: 'Masala Dosa', pricePaisa: 13_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000132', slotId: '61000000-0000-4000-8000-000000000232', name: 'Idli Sambar', pricePaisa: 9_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000133', slotId: '61000000-0000-4000-8000-000000000233', name: 'Filter Coffee', pricePaisa: 4_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000134', slotId: '61000000-0000-4000-8000-000000000234', name: 'Uttapam', pricePaisa: 14_000, veg: true },
    ],
  },
  {
    id: '61000000-0000-4000-8000-000000000005',
    name: 'Burger Block',
    cuisine: 'Burgers',
    location: 'Gurgaon Sector 29',
    lat: 28.4551,
    lng: 77.0255,
    products: [
      { id: '61000000-0000-4000-8000-000000000141', slotId: '61000000-0000-4000-8000-000000000241', name: 'Cheese Burger', pricePaisa: 15_900, veg: true },
      { id: '61000000-0000-4000-8000-000000000142', slotId: '61000000-0000-4000-8000-000000000242', name: 'Chicken Burger', pricePaisa: 18_900, veg: false },
      { id: '61000000-0000-4000-8000-000000000143', slotId: '61000000-0000-4000-8000-000000000243', name: 'Peri Peri Fries', pricePaisa: 9_900, veg: true },
      { id: '61000000-0000-4000-8000-000000000144', slotId: '61000000-0000-4000-8000-000000000244', name: 'Thick Shake', pricePaisa: 12_000, veg: true },
    ],
  },
  {
    id: '61000000-0000-4000-8000-000000000006',
    name: 'Chole Bhature Hub',
    cuisine: 'North Indian',
    location: 'Gurgaon Sector 29',
    lat: 28.4602,
    lng: 77.0319,
    rating: { sum: 94, count: 20 },
    products: [
      { id: '61000000-0000-4000-8000-000000000151', slotId: '61000000-0000-4000-8000-000000000251', name: 'Chole Bhature', pricePaisa: 12_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000152', slotId: '61000000-0000-4000-8000-000000000252', name: 'Paneer Kulcha', pricePaisa: 14_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000153', slotId: '61000000-0000-4000-8000-000000000253', name: 'Sweet Lassi', pricePaisa: 5_000, veg: true },
      { id: '61000000-0000-4000-8000-000000000154', slotId: '61000000-0000-4000-8000-000000000254', name: 'Dal Makhani', pricePaisa: 16_000, veg: true },
    ],
  },
];
