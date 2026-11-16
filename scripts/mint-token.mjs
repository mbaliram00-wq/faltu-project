#!/usr/bin/env node
/**
 * Mint an opaque session token via @faltu/utils/auth.
 * Usage: NODE_ENV=development ALLOW_DEV_SESSION_MINT=1 pnpm mint-token [role] [sub-uuid]
 * Local-only OTP bypass for seeded demo identities; never use with shared or production Redis.
 */
if (process.env.NODE_ENV !== 'development' || process.env.ALLOW_DEV_SESSION_MINT !== '1') {
  console.error('Refusing to mint a demo session: set NODE_ENV=development and ALLOW_DEV_SESSION_MINT=1 for isolated local development only.');
  process.exit(1);
}

import { createSession } from '../packages/utils/dist/auth.js';
import { Redis } from 'ioredis';

const ROLES = [
  'buyer', 'admin', 'partner', 'picker', 'packer', 'rider', 'kitchen',
  'manager', 'support', 'supplier',
];
const roleArg = process.argv[2] ?? 'buyer';
const role = roleArg === 'rider2' ? 'rider' : ROLES.includes(roleArg) ? roleArg : 'buyer';

const IDS = {
  buyer: '11111111-1111-4111-8111-111111111111',
  admin: '99999999-9999-4999-8999-999999999999',
  partner: '88888888-8888-4888-8888-888888888888',
  picker: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  packer: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  rider: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  rider2: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
  kitchen: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  manager: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  support: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  supplier: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
};
const STORE_ID = '22222222-2222-4222-8222-222222222222';
const STORE_ROLES = new Set(['partner', 'picker', 'packer', 'rider', 'kitchen', 'manager', 'supplier']);

const sub = process.argv[3] ?? (roleArg === 'rider2' ? IDS.rider2 : IDS[role]);

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = new Redis(redisUrl);
const kv = {
  get: (k) => redis.get(k),
  set: (k, v, ttlSec) => redis.set(k, v, 'EX', ttlSec),
  del: (k) => redis.del(k),
};

const { token } = await createSession(kv, {
  sub,
  role,
  ...(STORE_ROLES.has(role) ? { storeId: STORE_ID } : {}),
});
console.log(token);
await redis.quit();