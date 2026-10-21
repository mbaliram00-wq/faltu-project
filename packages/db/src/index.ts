import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
const { Pool } = pkg;

import { PrismaClient } from './generated/prisma/client.js';

const pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
const adapter = new PrismaPg(pool);
export const prisma = new PrismaClient({ adapter });
export { Prisma } from './generated/prisma/client.js';
export { StockSlotStatus, ReturnStatus } from './generated/prisma/enums.js';
