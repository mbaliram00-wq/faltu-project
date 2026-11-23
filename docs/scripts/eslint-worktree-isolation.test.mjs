import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

// These copies are for local PR verification, not part of the active source gate.
test.each([
  '.worktrees/pr-307/packages/modules/payment/src/routes.ts',
  '.wt/pr-319/packages/modules/order/src/repository.ts',
  'wt-pr-304/apps/buyer-mobile/src/domain/checkout.ts',
  'faltu-verify/pr-307/apps/backend/monolith/src/server.ts',
  'faltu-worktrees/pr-307/apps/buyer-web/src/main.ts',
  'faltu-pr-worktrees/pr-307/packages/modules/cart/src/service.ts',
])('ESLint does not lint worktree copy %s', async (relativePath) => {
  expect(await eslint.isPathIgnored(resolve(root, relativePath))).toBe(true);
});

test('ESLint still checks active order source', async () => {
  expect(await eslint.isPathIgnored(resolve(root, 'packages/modules/order/src/state-machine.ts'))).toBe(false);
});
