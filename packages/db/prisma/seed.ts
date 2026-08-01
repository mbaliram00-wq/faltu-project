import net from 'node:net';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { SEED } from './seed-ids.js';

const { Pool } = pkg;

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
  await redisSetEx(redisUrl, `werone:rider:loc:${SEED.riderId}`, near, ttl);
  await redisSetEx(redisUrl, `werone:rider:loc:${SEED.rider2Id}`, far, ttl);
}

async function main() {
  const store = await prisma.store.upsert({
    where: { id: SEED.storeId },
    update: { name: 'WerOne Demo Store', location: 'Gurgaon Sector 29' },
    create: {
      id: SEED.storeId,
      name: 'WerOne Demo Store',
      location: 'Gurgaon Sector 29',
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.buyerId },
    update: { role: 'buyer', phone: '+919876543210', email: 'buyer@demo.werone.local' },
    create: {
      id: SEED.buyerId,
      role: 'buyer',
      phone: '+919876543210',
      email: 'buyer@demo.werone.local',
      accountAgeDays: 90,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.adminId },
    update: { role: 'admin', email: 'admin@demo.werone.local' },
    create: {
      id: SEED.adminId,
      role: 'admin',
      phone: '+919999999999',
      email: 'admin@demo.werone.local',
      accountAgeDays: 365,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.partnerId },
    update: { role: 'partner', email: 'partner@demo.werone.local' },
    create: {
      id: SEED.partnerId,
      role: 'partner',
      phone: '+918888888888',
      email: 'partner@demo.werone.local',
      accountAgeDays: 180,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.pickerId },
    update: { role: 'picker', email: 'picker@demo.werone.local' },
    create: {
      id: SEED.pickerId,
      role: 'picker',
      phone: '+917777777777',
      email: 'picker@demo.werone.local',
      accountAgeDays: 60,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.riderId },
    update: { role: 'rider', email: 'rider@demo.werone.local' },
    create: {
      id: SEED.riderId,
      role: 'rider',
      phone: '+916666666666',
      email: 'rider@demo.werone.local',
      accountAgeDays: 45,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.rider2Id },
    update: { role: 'rider', email: 'rider2@demo.werone.local' },
    create: {
      id: SEED.rider2Id,
      role: 'rider',
      phone: '+916666666667',
      email: 'rider2@demo.werone.local',
      accountAgeDays: 30,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.kitchenId },
    update: { role: 'kitchen', email: 'kitchen@demo.werone.local' },
    create: {
      id: SEED.kitchenId,
      role: 'kitchen',
      phone: '+915555555555',
      email: 'kitchen@demo.werone.local',
      accountAgeDays: 120,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.managerId },
    update: { role: 'manager', email: 'manager@demo.werone.local' },
    create: {
      id: SEED.managerId,
      role: 'manager',
      phone: '+914444444444',
      email: 'manager@demo.werone.local',
      accountAgeDays: 200,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.supportId },
    update: { role: 'support', email: 'support@demo.werone.local' },
    create: {
      id: SEED.supportId,
      role: 'support',
      phone: '+913333333333',
      email: 'support@demo.werone.local',
      accountAgeDays: 300,
    },
  });

  await prisma.user.upsert({
    where: { id: SEED.supplierId },
    update: { role: 'supplier', email: 'supplier@demo.werone.local' },
    create: {
      id: SEED.supplierId,
      role: 'supplier',
      phone: '+912222222222',
      email: 'supplier@demo.werone.local',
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
      description: 'Seed product used in API.md examples',
      imageUrl: '/images/' + SEED.productId,
    },
    create: {
      id: SEED.productId,
      storeId: store.id,
      name: 'Amul Butter 100g',
      description: 'Seed product used in API.md examples',
      pricePaisa: SEED.productPricePaisa,
      category: 'Dairy',
      imageUrl: '/images/' + SEED.productId,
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
    },
    create: {
      id: SEED.product2Id,
      storeId: store.id,
      name: 'Toned Milk 1L',
      pricePaisa: SEED.product2PricePaisa,
      category: 'Beverages',
      imageUrl: '/images/' + SEED.product2Id,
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
    },
    create: {
      id: SEED.product3Id,
      storeId: store.id,
      name: 'Amul Cheese 200g',
      pricePaisa: SEED.product3PricePaisa,
      category: 'Dairy',
      imageUrl: '/images/' + SEED.product3Id,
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

  console.log('Seeded demo data aligned with docs/API.md:');
  console.log(`  buyerId   ${SEED.buyerId}  (role=buyer)`);
  console.log(`  adminId   ${SEED.adminId}  (role=admin)`);
  console.log(`  partnerId ${SEED.partnerId}  (role=partner; JWT storeId=${SEED.storeId})`);
  console.log(`  pickerId  ${SEED.pickerId}  (role=picker)`);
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
