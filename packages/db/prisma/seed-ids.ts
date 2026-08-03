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
  /** Within the 1.3× substitute cap (butter 4500 → ≤5850); premium-but-legal demo swap */
  product3PricePaisa: 5000,
  product3AvailableQty: 50,
  slotAvailableId: '55555555-5555-4555-8555-555555555555',
  slotHardId: '66666666-6666-4666-8666-666666666666',
  productPricePaisa: 4500,
  product2PricePaisa: 12_500,
  /** GET /inventory returns available: 42, reserved: 3 */
  availableQty: 42,
  reservedQty: 3,
  product2AvailableQty: 100,
} as const;
