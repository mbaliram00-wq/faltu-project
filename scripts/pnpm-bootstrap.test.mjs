import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

// Execute only the package-manager recipe, never make setup (which can seed
// databases). A mock-only PATH prevents downloads and global installations.
const makefile = readFileSync(new URL('../Makefile', import.meta.url), 'utf8');
const setup = makefile.split('\nsetup:\n')[1]?.split('\ndev:\n')[0] ?? '';
const start = setup.indexOf('\t@if [[ "$$(pnpm --version');
const end = setup.indexOf('\n\t@docker info', start);
assert.ok(start >= 0 && end > start, 'pnpm bootstrap recipe not found');
const recipe = setup.slice(start, end);

function runBootstrap({ initial = '10.32.0', corepack = false, target = '10.33.0', fail = false } = {}) {
  const make = execFileSync('/bin/bash', ['-c', 'command -v make'], { encoding: 'utf8' }).trim();
  const root = mkdtempSync(join(tmpdir(), 'faltu-pnpm-bootstrap-'));
  try {
    writeFileSync(join(root, 'version'), initial);
    writeFileSync(join(root, 'calls'), '');
    writeFileSync(join(root, 'Makefile'), `SHELL := /bin/bash\n.PHONY: bootstrap\nbootstrap:\n${recipe}\n`);
    const script = (name, body) => writeFileSync(join(root, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });
    script('pnpm', 'IFS= read -r version < "$MOCK_ROOT/version" || :; printf "%s\\n" "$version"');
    const install = '[[ "$FAIL_INSTALL" != 1 ]] || exit 1; printf "%s\\n" "$TARGET_VERSION" > "$MOCK_ROOT/version"';
    script('npm', 'printf "npm %s\\n" "$*" >> "$MOCK_ROOT/calls"; ' + install);
    if (corepack) {
      script('corepack', 'printf "corepack %s\\n" "$*" >> "$MOCK_ROOT/calls"; if [[ "$1" == prepare ]]; then ' + install + '; fi');
    }
    const result = spawnSync(make, ['-f', join(root, 'Makefile'), 'bootstrap'], {
      cwd: root, encoding: 'utf8', timeout: 5_000,
      env: { PATH: root, MOCK_ROOT: root, TARGET_VERSION: target, FAIL_INSTALL: fail ? '1' : '0' },
    });
    assert.ifError(result.error);
    return { status: result.status, calls: readFileSync(join(root, 'calls'), 'utf8').split('\n').filter(Boolean) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('skips installation when the exact pnpm version is already present', () => {
  assert.deepEqual(runBootstrap({ initial: '10.33.0' }), { status: 0, calls: [] });
});
it('uses npm when Corepack is unavailable', () => {
  assert.deepEqual(runBootstrap(), { status: 0, calls: ['npm install --global pnpm@10.33.0'] });
});
it('retains the existing Corepack path when installed', () => {
  assert.deepEqual(runBootstrap({ corepack: true }), {
    status: 0, calls: ['corepack enable', 'corepack prepare pnpm@10.33.0 --activate'],
  });
});
it('fails closed when npm installation fails', () => {
  assert.deepEqual(runBootstrap({ fail: true }), { status: 2, calls: ['npm install --global pnpm@10.33.0'] });
});
it('fails closed when Corepack preparation fails', () => {
  assert.deepEqual(runBootstrap({ corepack: true, fail: true }), {
    status: 2, calls: ['corepack enable', 'corepack prepare pnpm@10.33.0 --activate'],
  });
});
it('rejects a different version even if installation exits successfully', () => {
  assert.deepEqual(runBootstrap({ target: '10.34.0' }), { status: 2, calls: ['npm install --global pnpm@10.33.0'] });
});
