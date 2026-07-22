import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
const { Pool } = pkg;

import { PrismaClient } from '../src/generated/prisma/client.js';

const pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const store = await prisma.store.upsert({
    where: { id: 'seed-store-1' },
    update: {},
    create: { id: 'seed-store-1', name: 'Demo Store', location: 'Gurgaon Sector 29' },
  });

  await prisma.product.upsert({
    where: { id: 'seed-product-1' },
    update: {},
    create: {
      id: 'seed-product-1',
      storeId: store.id,
      name: 'Sample Product',
      pricePaisa: 10000,
      category: 'Groceries',
    },
  });

  await prisma.user.upsert({
    where: { id: 'seed-buyer-1' },
    update: {},
    create: { id: 'seed-buyer-1', role: 'buyer', phone: '+919999999999' },
  });

  await prisma.product.upsert({
    where: { id: 'seed-product-2' },
    update: {},
    create: {
      id: 'seed-product-2',
      storeId: store.id,
      name: 'Premium Product',
      pricePaisa: 50000,
      category: 'Premium',
    },
  });

  await prisma.stockSlot.upsert({
    where: { id: 'seed-slot-1' },
    update: {},
    create: { id: 'seed-slot-1', storeId: store.id, productId: 'seed-product-1', quantity: 100, status: 'AVAILABLE' },
  });

  await prisma.stockSlot.upsert({
    where: { id: 'seed-slot-2' },
    update: {},
    create: { id: 'seed-slot-2', storeId: store.id, productId: 'seed-product-2', quantity: 50, status: 'AVAILABLE' },
  });

  console.log('Seeded DB: store, 2 products, 2 stock slots, buyer');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
