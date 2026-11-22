import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'scripts', 'eco.js');

function runHealth(failWs: boolean) {
  // The CLI executes curl on its PATH. Use a sandboxed fake, never real services.
  const dir = mkdtempSync(join(tmpdir(), 'faltu-eco-health-'));
  try {
    const fakeCurl = join(dir, 'curl');
    writeFileSync(fakeCurl, [
      '#!/bin/sh',
      failWs ? 'case "$*" in *3001*) exit 22 ;; esac' : ':',
      'exit 0',
      '',
    ].join('\n'));
    chmodSync(fakeCurl, 0o755);
    return spawnSync(process.execPath, [CLI, 'health'], {
      cwd: ROOT, encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Faltu developer ecosystem CLI', () => {
  it('wires the documented pnpm eco command to the actual existing CLI', () => {
    const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(root.scripts.eco).toBe('node scripts/eco.js');
    const help = spawnSync(process.execPath, [CLI, 'help'], { cwd: ROOT, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('pnpm eco <command>');
  });

  it.skipIf(process.platform === 'win32')('fails health when WebSocket is down, even if monolith responds', () => {
    const result = runHealth(true);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('FAIL: http://localhost:3001/health');
  });

  it.skipIf(process.platform === 'win32')('passes health only when both configured endpoints respond', () => {
    const result = runHealth(false);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('OK: http://localhost:3000/health');
    expect(result.stdout).toContain('OK: http://localhost:3001/health');
  });
});
