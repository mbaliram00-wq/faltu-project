import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

const composeFile = resolve('docker-compose.yml');

export async function setup(): Promise<void> {
  execSync(`docker compose -f ${composeFile} up -d postgres redis-state --wait`, { stdio: 'inherit' });

  const prisma = resolve('node_modules/.pnpm/@prisma/client@*/node_modules/.prisma/client');
  execSync('pnpm --filter @faltu/db exec prisma migrate deploy', { stdio: 'inherit' });
  execSync('pnpm --filter @faltu/db exec prisma db seed', { stdio: 'inherit' });
}

export async function teardown(): Promise<void> {
  execSync(`docker compose -f ${composeFile} down`, { stdio: 'inherit' });
}
