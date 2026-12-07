import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const SCRIPT = new URL('./verify-trivy-policy.mjs', import.meta.url).pathname;
const ALLOWLIST = new URL('./trivy-exception-allowlist.json', import.meta.url).pathname;

function run(scanObj, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'trivy-'));
  const scanPath = join(dir, 'scan.json');
  if (scanObj !== null) writeFileSync(scanPath, typeof scanObj === 'string' ? scanObj : JSON.stringify(scanObj));
  const args = scanObj === null ? ['/no/such/file.json'] : [scanPath];
  if (opts.allowlist) args.push('--allowlist', opts.allowlist);
  if (opts.image) args.push('--image', opts.image);
  if (opts.today) process.env.TRIVY_TODAY = opts.today; // not used by script; ignore
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  return r;
}

function baseScan(vulns) {
  return {
    ArtifactName: 'faltu-monolith',
    Results: [{ Target: 'faltu-monolith (debian 13.8)', Vulnerabilities: vulns }],
  };
}

const LISTED = {
  VulnerabilityID: 'CVE-2026-76642',
  PkgName: 'util-linux',
  InstalledVersion: '2.41.5-0+deb13u1',
  FixedVersion: '',
  Severity: 'HIGH',
};

test('positive: only approved unfixed HIGH passes', () => {
  const r = run(baseScan([LISTED]), { image: 'faltu-monolith' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('negative: CRITICAL always fails', () => {
  const r = run(baseScan([{ ...LISTED, Severity: 'CRITICAL' }]), { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /CRITICAL not allowed/);
});

test('negative: unlisted HIGH fails', () => {
  const r = run(baseScan([{ ...LISTED, VulnerabilityID: 'CVE-2099-1' }]), { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unlisted HIGH/);
});

test('negative: newly fixable HIGH fails', () => {
  const r = run(baseScan([{ ...LISTED, FixedVersion: '2.42.4-1' }]), { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /fixable HIGH/);
});

test('negative: scoped mismatch (wrong package) fails', () => {
  const r = run(baseScan([{ ...LISTED, PkgName: 'openssl' }]), { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unlisted HIGH/);
});

test('negative: scoped mismatch (wrong image) fails', () => {
  const r = run(baseScan([LISTED]), { image: 'other-image' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unlisted HIGH/);
});

test('negative: expired allowlist fails', () => {
  // Create an allowlist with a past expiry.
  const dir = mkdtempSync(join(tmpdir(), 'al-'));
  const p = join(dir, 'al.json');
  const policy = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
  policy.expires = '2020-01-01';
  writeFileSync(p, JSON.stringify(policy));
  const scanPath = join(dir, 'scan.json');
  writeFileSync(scanPath, JSON.stringify(baseScan([LISTED])));
  const r = spawnSync(process.execPath, [SCRIPT, scanPath, '--allowlist', p, '--image', 'faltu-monolith'], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /expired/);
});

test('negative: invalid scan JSON fails closed', () => {
  const r = run('{not json', { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
});

test('negative: missing scan file fails closed', () => {
  const r = run(null, { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
});

test('negative: missing Results array fails closed', () => {
  const r = run({ ArtifactName: 'x' }, { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Results must be an array/);
});

test('negative: invalid allowlist fails closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'al-'));
  const p = join(dir, 'al.json');
  writeFileSync(p, '{bad');
  const scanPath = join(dir, 'scan.json');
  writeFileSync(scanPath, JSON.stringify(baseScan([LISTED])));
  const r = spawnSync(process.execPath, [SCRIPT, scanPath, '--allowlist', p, '--image', 'faltu-monolith'], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  assert.notEqual(r.status, 0);
});

test('positive: MEDIUM/LOW findings do not fail', () => {
  const r = run(baseScan([{ ...LISTED, Severity: 'MEDIUM', VulnerabilityID: 'CVE-2099-2' }]), { image: 'faltu-monolith' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('positive: empty Results passes', () => {
  const r = run({ ArtifactName: 'faltu-monolith', Results: [] }, { image: 'faltu-monolith' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
