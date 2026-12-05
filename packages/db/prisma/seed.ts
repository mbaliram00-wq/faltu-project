import net from 'node:net';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { SEED, RESTAURANTS } from './seed-ids.js';
import { assertDemoSeedAllowed } from '../src/seed-guard.js';

const { Pool } = pkg;

// Fail closed before creating a database connection or mutating demo data.
assertDemoSeedAllowed(process.env);

const pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

/** Minimal Redis SET key value EX ttl via RESP (no ioredis dep in @faltu/db). */
function redisSetEx(url: string, key: string, value: string, ttlSec: number): Promise<void> {
  const u = new URL(url);
  const host = u.hostname || '127.0.0.1';
  const port = Number(u.port || 6379);
  const bulk = (s: string) => `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  const cmd =
    `*5\r\n` +
    bulk('SET') +
    bulk(key) +
    bulk(value) +
    bulk('EX') +
    bulk(String(ttlSec));
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port }, () => {
      sock.write(cmd);
    });
    let buf = '';
    sock.setTimeout(3000);
    sock.on('data', (d) => {
      buf += d.toString();
      if (buf.includes('\r\n')) {
        sock.end();
        if (buf.startsWith('+OK') || buf.startsWith('$')) resolve();
        else reject(new Error(`redis SET failed: ${buf.trim()}`));
      }
    });
    sock.on('error', reject);
    sock.on('timeout', () => {
      sock.destroy();
      reject(new Error('redis timeout'));
    });
  });
}

/** Minimal Redis DEL key [key ...] via RESP (no ioredis dep in @faltu/db). */
function redisDel(url: string, keys: string[]): Promise<void> {
  if (keys.length === 0) return Promise.resolve();
  const u = new URL(url);
  const host = u.hostname || '127.0.0.1';
  const port = Number(u.port || 6379);
  const bulk = (s: string) => `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  const cmd = `*${keys.length + 1}\r\n` + bulk('DEL') + keys.map(bulk).join('');
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port }, () => {
      sock.write(cmd);
    });
    let buf = '';
    sock.setTimeout(3000);
    sock.on('data', (d) => {
      buf += d.toString();
      if (buf.includes('\r\n')) {
        sock.end();
        if (buf.startsWith(':')) resolve();
        else reject(new Error(`redis DEL failed: ${buf.trim()}`));
      }
    });
    sock.on('error', reject);
    sock.on('timeout', () => {
      sock.destroy();
      reject(new Error('redis timeout'));
    });
  });
}

async function seedRiderLocationsRedis(redisUrl: string): Promise<void> {
  const ttl = 86_400;
  const now = new Date().toISOString();
  // rider near store; rider2 farther SE (demo haversine)
  const near = JSON.stringify({
    riderId: SEED.riderId,
    lat: 28.461,
    lng: 77.028,
    updatedAt: now,
  });
  const far = JSON.stringify({
    riderId: SEED.rider2Id,
    lat: 28.44,
    lng: 77.05,
    updatedAt: now,
  });
  await redisSetEx(redisUrl, `faltu:rider:loc:${SEED.riderId}`, near, ttl);
  await redisSetEx(redisUrl, `faltu:rider:loc:${SEED.rider2Id}`, far, ttl);
}

/**
 * Seed KV-backed state that is still read by the running system:
 * store rating aggregates + retail-media counters + image metadata.
 * Removed modules (gourmet, bnpl, pharmacy, kitchen, subscriptions) no longer
 * read Redis — seeding their keys only made the demo look richer than it is.
 */
async function seedVerticalKvs(redisUrl: string): Promise<void> {
  const ttl = 90 * 86_400;
  const now = new Date().toISOString();
  const set = (k: string, v: unknown) => redisSetEx(redisUrl, k, JSON.stringify(v), ttl);

  // The demo city is open around the clock so lifecycle smokes and the
  // integration suite never depend on the wall clock. 00:00-00:00 is the
  // documented 24h schedule; real cities keep their configured window.
  await set('faltu:city:gurgaon', { openLocal: '00:00', closeLocal: '00:00' });

  // Store rating aggregates (FOOD_HOME.md) — shape {sum,count} per rating.ts
  for (const r of RESTAURANTS) {
    if (r.rating) await set(`faltu:store:rating:${r.id}`, { sum: r.rating.sum, count: r.rating.count });
  }

  // Ads counters: ranking uses click/impression from `faltu:ads:count:{id}:*`
  // (modules/ads). Zero counters → score 0 → no sponsored slot in the buyer feed.
  await redisSetEx(redisUrl, `faltu:ads:count:${SEED.adCampaignId}:impression`, '100', ttl);
  await redisSetEx(redisUrl, `faltu:ads:count:${SEED.adCampaignId}:click`, '5', ttl);

  // Image meta for CLS (product 800x600)
  await set(`faltu:img:${SEED.productId}`, {
    productId: SEED.productId, url: `/images/${SEED.productId}`,
    width: 800, height: 600, version: 'seed', updatedAt: now,
  });

  // Keys this seed used to write for modules that no longer exist (gourmet,
  // bnpl, pharmacy, kitchen, subscriptions) or that live in Postgres (ads
  // campaigns). Nothing reads them; leaving them keeps fake demo state (a
  // gourmet price above the product MRP) alive in the dev Redis.
  await redisDel(redisUrl, [
    `faltu:kitchen:${SEED.kitchenId}`,
    'faltu:kitchen:menu:aaaaaaaa-aaaa-4aaa-8aaa-0000000000c1',
    'faltu:kitchen:menu:aaaaaaaa-aaaa-4aaa-8aaa-0000000000c2',
    `faltu:kitchen:items:${SEED.kitchenId}`,
    'faltu:rx:pharm:bbbbbbbb-bbbb-4bbb-8bbb-0000000000d1',
    'faltu:rx:item:bbbbbbbb-bbbb-4bbb-8bbb-0000000000e1',
    'faltu:rx:item:bbbbbbbb-bbbb-4bbb-8bbb-0000000000e2',
    'faltu:rx:items:bbbbbbbb-bbbb-4bbb-8bbb-0000000000d1',
    `faltu:sup:acct:${SEED.supplierId}`,
    `faltu:gourmet:${SEED.product2Id}`,
    'faltu:sub:invite:DEMO100',
    `faltu:ads:campaign:${SEED.adCampaignId}`,
    'faltu:ads:brand:brand-amul',
    'faltu:ads:cat:dairy',
    'faltu:ads:kw:butter',
    `faltu:bnpl:acct:${SEED.buyerId}`,
  ]);

  console.log('  kv: seeded ratings/ads-counters/images (stale module keys removed)');
}

async function main() {
  // Never clear payout, clawback, or financial-settlement tables here.
  // Demo seeding is repeatable through fixed-ID upserts; financial ledgers are
  // operational records and must be cleaned only by isolated test fixtures.

  // Partner must exist before Store.partnerId FK (fresh DB).
  await prisma.user.upsert({
    where: { id: SEED.partnerId },
    update: { role: 'partner', email: 'partner@demo.faltu.local' },
    create: {
      id: SEED.partnerId,
      role: 'partner',
      phone: '+918888888888',
      email: 'partner@demo.faltu.local',
      accountAgeDays: 180,
    },
  });

  const store = await prisma.store.upsert({
    where: { id: SEED.storeId },
    // A city-scoped outlet must carry its own coordinates: without them the
    // serviceability contract fails closed for every address (config/service.ts).
    // Sector 29 anchor, matching DEFAULT_CITIES.gurgaon and its 3 km radius.
    update: {
      name: 'Faltu Demo Store',
      location: 'Gurgaon Sector 29',
      partnerId: SEED.partnerId,
      cuisine: null,
      citySlug: 'gurgaon',
      lat: 28.4595,
      lng: 77.0266,
      radiusKm: 3,
    },
    create: {
      id: SEED.storeId,
      name: 'Faltu Demo Store',
      location: 'Gurgaon Sector 29',
      partnerId: SEED.partnerId,
      citySlug: 'gurgaon',
      lat: 28.4595,
      lng: 77.0266,
      radiusKm: 3,
    },
  });

  const blocklistSeed: {
    pattern: string;
    type: 'exact' | 'regex';
    reason: string;
    action: string;
  }[] = [
    {
      pattern: '<\\s*script',
      type: 'regex',
      reason: 'HTML_SCRIPT_INJECTION',
      action: 'BLOCK',
    },
    {
      pattern: '\\b\\+?[0-9]{10,15}\\b',
      type: 'regex',
      reason: 'PII_PHONE',
      action: 'BLOCK',
    },
    {
      pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b',
      type: 'regex',
      reason: 'PII_EMAIL',
      action: 'BLOCK',
    },
    {
      pattern: '\\bUPI\\s+[0-9a-zA-Z._-]+@[a-zA-Z]{2,}\\b',
      type: 'regex',
      reason: 'PII_UPI',
      action: 'BLOCK',
    },
    {
      pattern: 'scam',
      type: 'exact',
      reason: 'PROFANITY_BLOCKLIST',
      action: 'FLAG',
    },
  ];
  for (const entry of blocklistSeed) {
    await prisma.blocklistEntry.upsert({
      where: { id: entry.pattern },
      update: {},
      create: { id: entry.pattern, ...entry },
    });
  }

  await prisma.user.upsert({
    where: { id: SEED.buyerId },
    update: { role: 'buyer', phone: '+919876543210', email: 'buyer@demo.faltu.local' },
    create: {
      id: SEED.buyerId,
      role: 'buyer',
      phone: '+919876543210',
      email: 'buyer@demo.faltu.local',
      accountAgeDays: 90,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.adminId },
    update: { role: 'admin', email: 'admin@demo.faltu.local' },
    create: {
      id: SEED.adminId,
      role: 'admin',
      phone: '+919999999999',
      email: 'admin@demo.faltu.local',
      accountAgeDays: 365,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.partnerId },
    update: { role: 'partner', email: 'partner@demo.faltu.local' },
    create: {
      id: SEED.partnerId,
      role: 'partner',
      phone: '+918888888888',
      email: 'partner@demo.faltu.local',
      accountAgeDays: 180,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.pickerId },
    update: { role: 'picker', email: 'picker@demo.faltu.local' },
    create: {
      id: SEED.pickerId,
      role: 'picker',
      phone: '+917777777777',
      email: 'picker@demo.faltu.local',
      accountAgeDays: 60,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.packerId },
    update: { role: 'packer', email: 'packer@demo.faltu.local' },
    create: {
      id: SEED.packerId,
      role: 'packer',
      phone: '+915555555551',
      email: 'packer@demo.faltu.local',
      accountAgeDays: 40,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.riderId },
    update: { role: 'rider', email: 'rider@demo.faltu.local' },
    create: {
      id: SEED.riderId,
      role: 'rider',
      phone: '+916666666666',
      email: 'rider@demo.faltu.local',
      accountAgeDays: 45,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.rider2Id },
    update: { role: 'rider', email: 'rider2@demo.faltu.local' },
    create: {
      id: SEED.rider2Id,
      role: 'rider',
      phone: '+916666666667',
      email: 'rider2@demo.faltu.local',
      accountAgeDays: 30,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.kitchenId },
    update: { role: 'kitchen', email: 'kitchen@demo.faltu.local' },
    create: {
      id: SEED.kitchenId,
      role: 'kitchen',
      phone: '+915555555555',
      email: 'kitchen@demo.faltu.local',
      accountAgeDays: 120,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.managerId },
    update: { role: 'manager', email: 'manager@demo.faltu.local' },
    create: {
      id: SEED.managerId,
      role: 'manager',
      phone: '+914444444444',
      email: 'manager@demo.faltu.local',
      accountAgeDays: 200,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.supportId },
    update: { role: 'support', email: 'support@demo.faltu.local' },
    create: {
      id: SEED.supportId,
      role: 'support',
      phone: '+913333333333',
      email: 'support@demo.faltu.local',
      accountAgeDays: 300,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.supplierId },
    update: { role: 'supplier', email: 'supplier@demo.faltu.local' },
    create: {
      id: SEED.supplierId,
      role: 'supplier',
      phone: '+912222222222',
      email: 'supplier@demo.faltu.local',
      accountAgeDays: 400,
    },
  });

  await prisma.product.upsert({
    where: { id: SEED.productId },
    update: {
      name: 'Amul Butter 100g',
      pricePaisa: SEED.productPricePaisa,
      storeId: store.id,
      category: 'Dairy',
      description: null,
      imageUrl: '/images/' + SEED.productId,
      brand: 'Amul',
      packSize: '100 g',
      unit: 'g',
      mrpPaisa: 5000,
      variantGroupId: SEED.variantGroups.butter,
      variantLabel: '100 g',
      veg: true,
      barcode: '8901030500015',
      location: 'Chiller 2 · Rack B3',
    },
    create: {
      id: SEED.productId,
      storeId: store.id,
      name: 'Amul Butter 100g',
      description: null,
      pricePaisa: SEED.productPricePaisa,
      category: 'Dairy',
      imageUrl: '/images/' + SEED.productId,
      brand: 'Amul',
      packSize: '100 g',
      unit: 'g',
      mrpPaisa: 5000,
      variantGroupId: SEED.variantGroups.butter,
      variantLabel: '100 g',
      veg: true,
      barcode: '8901030500015',
      location: 'Chiller 2 · Rack B3',
    },
  });

  await prisma.product.upsert({
    where: { id: SEED.product2Id },
    update: {
      name: 'Toned Milk 1L',
      pricePaisa: SEED.product2PricePaisa,
      storeId: store.id,
      category: 'Beverages',
      imageUrl: '/images/' + SEED.product2Id,
      brand: 'Amul',
      packSize: '1 L',
      unit: 'ml',
      mrpPaisa: 7_500,
      variantGroupId: SEED.variantGroups.milk,
      variantLabel: '1 L',
      veg: true,
      // Barcoded so the picker can scan-confirm it; the pack size is the
      // variant sibling of the 500 ml and 2 L rows.
      barcode: '8901030500022',
      location: 'Chiller 1 · Rack A1',
      description: 'Double-toned milk, homogenised, pouch',
    },
    create: {
      id: SEED.product2Id,
      storeId: store.id,
      name: 'Toned Milk 1L',
      pricePaisa: SEED.product2PricePaisa,
      category: 'Beverages',
      imageUrl: '/images/' + SEED.product2Id,
      brand: 'Amul',
      packSize: '1 L',
      unit: 'ml',
      mrpPaisa: 7_500,
      variantGroupId: SEED.variantGroups.milk,
      variantLabel: '1 L',
      veg: true,
      barcode: '8901030500022',
      location: 'Chiller 1 · Rack A1',
      description: 'Double-toned milk, homogenised, pouch',
    },
  });

  // Unique (storeId, productId, status) — AVAILABLE + HARD for reserved demo
  await prisma.stockSlot.upsert({
    where: { id: SEED.slotAvailableId },
    update: { quantity: SEED.availableQty, status: 'AVAILABLE', storeId: store.id, productId: SEED.productId },
    create: {
      id: SEED.slotAvailableId,
      storeId: store.id,
      productId: SEED.productId,
      quantity: SEED.availableQty,
      status: 'AVAILABLE',
    },
  });

  await prisma.stockSlot.upsert({
    where: { id: SEED.slotHardId },
    update: { quantity: SEED.reservedQty, status: 'HARD', storeId: store.id, productId: SEED.productId },
    create: {
      id: SEED.slotHardId,
      storeId: store.id,
      productId: SEED.productId,
      quantity: SEED.reservedQty,
      status: 'HARD',
    },
  });

  await prisma.stockSlot.upsert({
    where: { id: '77777777-7777-4777-8777-777777777777' },
    update: { quantity: SEED.product2AvailableQty, status: 'AVAILABLE' },
    create: {
      id: '77777777-7777-4777-8777-777777777777',
      storeId: store.id,
      productId: SEED.product2Id,
      quantity: SEED.product2AvailableQty,
      status: 'AVAILABLE',
    },
  });

  await prisma.product.upsert({
    where: { id: SEED.product3Id },
    update: {
      name: 'Amul Cheese 200g',
      pricePaisa: SEED.product3PricePaisa,
      storeId: store.id,
      category: 'Dairy',
      imageUrl: '/images/' + SEED.product3Id,
      brand: 'Amul',
      packSize: '200 g',
      unit: 'g',
      mrpPaisa: 5500,
      variantGroupId: SEED.variantGroups.cheese,
      variantLabel: '200 g',
      veg: true,
      barcode: '8901030500039',
      location: 'Chiller 2 · Rack C1',
      description: 'Processed cheddar cheese block',
    },
    create: {
      id: SEED.product3Id,
      storeId: store.id,
      name: 'Amul Cheese 200g',
      pricePaisa: SEED.product3PricePaisa,
      category: 'Dairy',
      imageUrl: '/images/' + SEED.product3Id,
      brand: 'Amul',
      packSize: '200 g',
      unit: 'g',
      mrpPaisa: 5500,
      variantGroupId: SEED.variantGroups.cheese,
      variantLabel: '200 g',
      veg: true,
      barcode: '8901030500039',
      location: 'Chiller 2 · Rack C1',
      description: 'Processed cheddar cheese block',
    },
  });

  await prisma.stockSlot.upsert({
    where: { id: '55550000-0000-4000-8000-000000000001' },
    update: { quantity: SEED.product3AvailableQty, status: 'AVAILABLE', storeId: store.id, productId: SEED.product3Id },
    create: {
      id: '55550000-0000-4000-8000-000000000001',
      storeId: store.id,
      productId: SEED.product3Id,
      quantity: SEED.product3AvailableQty,
      status: 'AVAILABLE',
    },
  });

  // Pack-size variants (PRODUCT_DETAILS.md §variants): sibling rows sharing a
  // variantGroupId; SKU stays productId so cart/order payloads don't change.
  const variantSeeds = [
    { id: SEED.butter200Id, slotId: SEED.butter200SlotId, name: 'Amul Butter 200g', pricePaisa: 8800, mrpPaisa: 9500, category: 'Dairy', packSize: '200 g', unit: 'g', variantGroupId: SEED.variantGroups.butter, variantLabel: '200 g', qty: 30, description: 'Pasteurised table butter' },
    { id: SEED.butter500Id, slotId: SEED.butter500SlotId, name: 'Amul Butter 500g', pricePaisa: 21_000, mrpPaisa: 22_500, category: 'Dairy', packSize: '500 g', unit: 'g', variantGroupId: SEED.variantGroups.butter, variantLabel: '500 g', qty: 25, description: 'Pasteurised table butter, family pack' },
    { id: SEED.milk500Id, slotId: SEED.milk500SlotId, name: 'Toned Milk 500ml', pricePaisa: 3300, mrpPaisa: 3800, category: 'Beverages', packSize: '500 ml', unit: 'ml', variantGroupId: SEED.variantGroups.milk, variantLabel: '500 ml', qty: 80, description: 'Double-toned milk, homogenised, pouch' },
    { id: SEED.milk2lId, slotId: SEED.milk2lSlotId, name: 'Toned Milk 2L', pricePaisa: 13_200, mrpPaisa: 14_500, category: 'Beverages', packSize: '2 L', unit: 'ml', variantGroupId: SEED.variantGroups.milk, variantLabel: '2 L', qty: 40, description: 'Double-toned milk, family pack' },
    { id: SEED.cheese400Id, slotId: SEED.cheese400SlotId, name: 'Amul Cheese 400g', pricePaisa: 9500, mrpPaisa: 10_500, category: 'Dairy', packSize: '400 g', unit: 'g', variantGroupId: SEED.variantGroups.cheese, variantLabel: '400 g', qty: 35, description: 'Processed cheddar cheese block, family pack' },
  ];
  for (const v of variantSeeds) {
    const product = {
      storeId: store.id,
      name: v.name,
      description: v.description,
      pricePaisa: v.pricePaisa,
      category: v.category,
      imageUrl: `/images/${v.id}`,
      brand: 'Amul',
      packSize: v.packSize,
      unit: v.unit,
      mrpPaisa: v.mrpPaisa,
      variantGroupId: v.variantGroupId,
      variantLabel: v.variantLabel,
      veg: true,
    };
    await prisma.product.upsert({
      where: { id: v.id },
      update: product,
      create: { id: v.id, ...product },
    });
    await prisma.stockSlot.upsert({
      where: { id: v.slotId },
      update: { quantity: v.qty, status: 'AVAILABLE', storeId: store.id, productId: v.id },
      create: { id: v.slotId, storeId: store.id, productId: v.id, quantity: v.qty, status: 'AVAILABLE' },
    });
  }
  console.log(`  variants: ${variantSeeds.length} sibling rows across 3 groups (butter/milk/cheese)`);

  // Retail media (ETERNAL_SPLIT): campaigns live in Postgres (modules/ads reads
  // prisma.adCampaign), not Redis — a Redis-only seed row was invisible to the
  // buyer feed and to the partner campaign manager.
  await prisma.adCampaign.upsert({
    where: { id: SEED.adCampaignId },
    update: { storeId: store.id, productId: SEED.productId, bidPaisa: 500, status: 'ACTIVE' },
    create: { id: SEED.adCampaignId, storeId: store.id, productId: SEED.productId, bidPaisa: 500, status: 'ACTIVE' },
  });

  // Food Home restaurants (FOOD_HOME.md): cuisine set = food, demo store stays
  // grocery (cuisine null). Category = cuisine so chip→search lands real hits.
  for (const r of RESTAURANTS) {
    const base = {
      name: r.name,
      location: r.location,
      // All RESTAURANTS fixtures are in Gurgaon Sector 29. Non-default
      // outlets need an explicit durable city for checkout/serviceability.
      citySlug: 'gurgaon',
      cuisine: r.cuisine,
      imageUrl: `/images/${r.id}`,
      lat: r.lat,
      lng: r.lng,
      partnerId: SEED.partnerId,
      // Demo restaurants are curated fixtures, not pending partner signups.
      // Keep them admin-approved so food discovery/E2E can place orders.
      approvedAt: new Date(),
    };
    await prisma.store.upsert({
      where: { id: r.id },
      update: base,
      create: { id: r.id, ...base },
    });
    for (const p of r.products) {
      const product = {
        storeId: r.id,
        name: p.name,
        pricePaisa: p.pricePaisa,
        category: r.cuisine,
        imageUrl: `/images/${p.id}`,
        description: `${r.cuisine} special`,
        veg: p.veg ?? null,
      };
      await prisma.product.upsert({
        where: { id: p.id },
        update: product,
        create: { id: p.id, ...product },
      });
      await prisma.stockSlot.upsert({
        where: { id: p.slotId },
        update: { quantity: 50, status: 'AVAILABLE', storeId: r.id, productId: p.id },
        create: { id: p.slotId, storeId: r.id, productId: p.id, quantity: 50, status: 'AVAILABLE' },
      });
    }
  }
  console.log(`  restaurants ${RESTAURANTS.length} (${RESTAURANTS.reduce((n, r) => n + r.products.length, 0)} dishes)`);

  // Staff mapping is the store boundary for OTP login and order access.
  // Kitchen works a menu store; floor roles work the grocery dark store.
  const staffSeed: { id: string; userId: string; storeId: string; name: string; phone: string; role: string }[] = [
    { id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a101', userId: SEED.pickerId, storeId: SEED.storeId, name: 'Demo picker', phone: '+917777777777', role: 'picker' },
    { id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a102', userId: SEED.packerId, storeId: SEED.storeId, name: 'Demo packer', phone: '+915555555551', role: 'packer' },
    { id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a103', userId: SEED.managerId, storeId: SEED.storeId, name: 'Demo manager', phone: '+914444444444', role: 'manager' },
    { id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a104', userId: SEED.supplierId, storeId: SEED.storeId, name: 'Demo supplier', phone: '+912222222222', role: 'supplier' },
    { id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a105', userId: SEED.kitchenId, storeId: RESTAURANTS[0]!.id, name: 'Demo kitchen', phone: '+915555555555', role: 'kitchen' },
  ];
  for (const member of staffSeed) {
    await prisma.staff.upsert({
      where: { storeId_userId: { storeId: member.storeId, userId: member.userId } },
      update: { name: member.name, phone: member.phone, role: member.role, active: true },
      create: member,
    });
  }
  console.log(`  staff     ${staffSeed.length} active assignments`);

  console.log('Seeded demo data aligned with docs/API.md:');
  console.log(`  buyerId   ${SEED.buyerId}  (role=buyer)`);
  console.log(`  adminId   ${SEED.adminId}  (role=admin)`);
  console.log(`  partnerId ${SEED.partnerId}  (role=partner; JWT storeId=${SEED.storeId})`);
  console.log(`  pickerId  ${SEED.pickerId}  (role=picker)`);
  console.log(`  packerId  ${SEED.packerId}  (role=packer)`);
  console.log(`  riderId   ${SEED.riderId}  (role=rider)`);
  console.log(`  rider2Id  ${SEED.rider2Id}  (role=rider; least-load pool)`);
  console.log(`  kitchenId ${SEED.kitchenId}  (role=kitchen)`);
  console.log(`  managerId ${SEED.managerId}  (role=manager)`);
  console.log(`  supportId ${SEED.supportId}  (role=support)`);
  console.log(`  supplierId ${SEED.supplierId}  (role=supplier; JWT storeId)`);
  console.log(`  storeId   ${SEED.storeId}`);
  console.log(`  productId ${SEED.productId}  (Amul Butter, ${SEED.productPricePaisa} paisa)`);
  console.log(`  inventory GET /inventory/${SEED.storeId}/${SEED.productId}`);
  console.log(`            → available=${SEED.availableQty} reserved=${SEED.reservedQty}`);
  console.log('  JWT: pnpm mint-token <role>');

  // Optional Stage 2: seed demo rider GPS into Redis for distance-aware auto-assign
  if (process.env['REDIS_URL']) {
    try {
      await seedRiderLocationsRedis(process.env['REDIS_URL']);
      await seedVerticalKvs(process.env['REDIS_URL']);
      console.log('  location: seeded rider GPS near + far of Gurgaon store (Redis)');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`  location: seed skipped (${msg})`);
    }
  }

  // Optional Stage 2: reindex products when Typesense is configured + catalog package built
  if (process.env['TYPESENSE_URL']) {
    try {
      const catalogUrl = new URL('../../modules/catalog/dist/index.js', import.meta.url);
      const catalog = await import(catalogUrl.href);
      const result = await catalog.reindexProductsToTypesense();
      if (result.skipped) {
        console.log('  typesense: skipped (no config)');
      } else {
        console.log(`  typesense: indexed ${result.indexed} product(s) → ${process.env['TYPESENSE_URL']}`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`  typesense: reindex skipped (${msg})`);
      console.log('            build catalog + start Typesense: make typesense-up && make typesense-reindex');
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
