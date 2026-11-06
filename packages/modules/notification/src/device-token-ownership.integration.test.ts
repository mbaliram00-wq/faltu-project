/**
 * PostgreSQL-backed push device-token ownership transfer.
 *
 * Requires the isolated disposable TEST_DATABASE_URL configured by
 * vitest.integration.ts. Never run against a developer or production database.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

const testDbUrl = rootEnv('TEST_DATABASE_URL');
const userA = randomUUID();
const userB = randomUUID();
const deviceToken = `fcm-integration-${randomUUID()}`;

let prisma: (typeof import('@faltu/db'))['prisma'];
let upsertDeviceToken: typeof import('./store.js')['upsertDeviceToken'];
let deviceTokenOf: typeof import('./store.js')['deviceTokenOf'];
let deleteDeviceTokenOf: typeof import('./store.js')['deleteDeviceTokenOf'];

beforeAll(async () => {
  if (!testDbUrl || !new URL(testDbUrl).pathname.toLowerCase().includes('test')) {
    throw new Error('device-token-ownership.integration requires an isolated TEST_DATABASE_URL');
  }

  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; vitest.integration.ts validates both URLs before setup.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('device-token-ownership.integration refuses to run against the dev database');
  }

  process.env.DATABASE_URL = testDbUrl;
  const db = await import('@faltu/db');
  prisma = db.prisma;
  const store = await import('./store.js');
  upsertDeviceToken = store.upsertDeviceToken;
  deviceTokenOf = store.deviceTokenOf;
  deleteDeviceTokenOf = store.deleteDeviceTokenOf;

  await prisma.user.create({ data: { id: userA, role: 'buyer' } });
  await prisma.user.create({ data: { id: userB, role: 'buyer' } });
});

afterAll(async () => {
  if (prisma) {
    await prisma.deviceToken.deleteMany({ where: { token: deviceToken } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.$disconnect();
  }
});

describe('device token ownership (PostgreSQL)', () => {
  it('transfers one native token to the new account and fences stale logout', async () => {
    await upsertDeviceToken(userA, deviceToken, 'android');

    const firstOwner = await prisma.deviceToken.findUnique({ where: { token: deviceToken } });
    expect(firstOwner?.userId).toBe(userA);
    expect((await deviceTokenOf(userA))?.token).toBe(deviceToken);

    await upsertDeviceToken(userB, deviceToken, 'android');

    const currentOwner = await prisma.deviceToken.findUnique({ where: { token: deviceToken } });
    expect(currentOwner?.userId).toBe(userB);
    expect(await deviceTokenOf(userA)).toBeNull();
    expect((await deviceTokenOf(userB))?.token).toBe(deviceToken);
    await expect(prisma.deviceToken.count({ where: { token: deviceToken } })).resolves.toBe(1);

    // A delayed/offline logout from A is scoped to A's former ownership and
    // cannot delete the token after B has claimed this physical installation.
    await expect(deleteDeviceTokenOf(userA, deviceToken)).resolves.toEqual({ deleted: 0 });
    await expect(prisma.deviceToken.findUnique({ where: { token: deviceToken } }))
      .resolves.toMatchObject({ userId: userB, token: deviceToken });
  });
});
