import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  scanDomainBoundaries,
  importReferences,
  crossingDomainBoundary,
} from './check-module-boundaries.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function workspace(files) {
  const root = mkdtempSync(join(tmpdir(), 'faltu-boundaries-'));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const filename = join(root, rel);
    mkdirSync(join(filename, '..'), { recursive: true });
    writeFileSync(filename, content);
  }
  return root;
}

describe('module architecture boundaries', () => {
  it('rejects direct sibling imports, re-exports, type imports, literal dynamic imports and require', () => {
    const source = [
      "import type { Payment } from '@faltu/modules/payment';",
      "export * from '@faltu/modules/inventory';",
      "import('@faltu/modules/dispatch');",
      "type A = import('@faltu/modules/cart').Cart;",
      "const x = require('@faltu/modules/returns');",
      "const y = require.resolve('@faltu/modules/config');",
      "import P = require('@faltu/modules/payment');",
    ].join('\n');
    const root = workspace({
      'packages/modules/order/src/service.ts': source,
      'packages/modules/payment/src/index.ts': 'export const ok = true;',
    });
    const found = scanDomainBoundaries(root);
    assert.equal(found.length, 7);
    assert.deepEqual(found.map((p) => p.import), [
      '@faltu/modules/payment', '@faltu/modules/inventory',
      '@faltu/modules/dispatch', '@faltu/modules/cart',
      '@faltu/modules/returns', '@faltu/modules/config',
      '@faltu/modules/payment',
    ]);
    assert.ok(found.every((p) => p.path === 'packages/modules/order/src/service.ts'));
  });

  it('detects relative traversal from one module into another (including .js specifiers)', () => {
    const root = workspace({
      'packages/modules/order/src/service.ts': "import { pay } from '../../payment/src/service.js';",
      'packages/modules/payment/src/service.ts': 'export const pay = 1;',
    });
    const problems = scanDomainBoundaries(root);
    assert.equal(problems.length, 1);
    assert.equal(problems[0].import, '../../payment/src/service.js');
  });

  it('allows local imports, legitimate shared libraries and literal comments/strings', () => {
    const root = workspace({
      'packages/modules/order/src/index.ts': [
        "import { create } from './repository.js';",
        "import type { Id } from '@faltu/types';",
        "import { prisma } from '@faltu/db';",
        "import '@faltu/modules/order';",
        "const documentation = \"import {x} from '@faltu/modules/payment'\";",
        "// export * from '@faltu/modules/inventory';",
        "const lazy = import('./lazy.js');",
      ].join('\n'),
      'packages/modules/order/src/repository.ts': 'export const create = true;',
    });
    assert.deepEqual(scanDomainBoundaries(root), []);
  });

  it('extracts only actual import references and does not misread templates', () => {
    const got = importReferences([
      'const x = "@faltu/modules/payment";',
      "// import '@faltu/modules/payment'",
      "import type { X } from '@faltu/modules/payment';",
      'import(' + String.fromCharCode(96) + '@faltu/modules/' + '$' + '{name}' + String.fromCharCode(96) + ');',
    ].join('\n'), 'order.ts');
    assert.equal(got.length, 1);
    assert.equal(got[0].line, 3);
  });

  it('does not treat paths outside packages/modules as sibling imports', () => {
    const root = workspace({ 'packages/modules/order/src/a.ts': 'export {};' });
    const filename = join(root, 'packages/modules/order/src/a.ts');
    const modules = join(root, 'packages/modules');
    assert.equal(crossingDomainBoundary('../../../../utils/src/index', 'order', filename, modules), false);
    assert.equal(crossingDomainBoundary('./service.js', 'order', filename, modules), false);
    assert.equal(crossingDomainBoundary('@faltu/modules/order', 'order', filename, modules), false);
    assert.equal(crossingDomainBoundary('@faltu/modules/order/../payment', 'order', filename, modules), true);
  });
});
