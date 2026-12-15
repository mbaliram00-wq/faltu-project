import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { isExpired } from './trivy-policy-clock.mjs';

const SCRIPT = new URL('./verify-trivy-policy.mjs', import.meta.url).pathname;
const ALLOWLIST = new URL('./trivy-exception-allowlist.json', import.meta.url).pathname;

function run(scanObj, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'trivy-'));
  const scanPath = join(dir, 'scan.json');
  if (scanObj !== null) writeFileSync(scanPath, typeof scanObj === 'string' ? scanObj : JSON.stringify(scanObj));
  const args = scanObj === null ? ['/no/such/file.json'] : [scanPath];
  if (opts.allowlist) args.push('--allowlist', opts.allowlist);
  if (opts.image) args.push('--image', opts.image);
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env },
  });
  rmSync(dir, { recursive: true, force: true });
  return r;
}

function baseScan(vulns, artifact = 'faltu-monolith') {
  return {
    SchemaVersion: 2,
    ArtifactName: artifact,
    Results: [
      { Target: 'faltu-monolith (debian 13.8)', Class: 'os-pkgs', Type: 'debian', Vulnerabilities: vulns },
    ],
  };
}

/** Run the policy with an allowlist mutated from the real one. */
function runWithPolicy(scanObj, mutate, extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'al-'));
  const p = join(dir, 'al.json');
  const policy = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
  mutate(policy);
  writeFileSync(p, JSON.stringify(policy));
  const scanPath = join(dir, 'scan.json');
  writeFileSync(scanPath, JSON.stringify(scanObj));
  const r = spawnSync(
    process.execPath,
    [SCRIPT, scanPath, '--allowlist', p, '--image', 'faltu-monolith'],
    { encoding: 'utf8', env: { ...process.env, ...extraEnv } },
  );
  rmSync(dir, { recursive: true, force: true });
  return r;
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
  assert.match(r.stderr, /image identity mismatch/);
});

test('negative: expired allowlist fails', () => {
  const r = runWithPolicy(baseScan([LISTED]), (policy) => { policy.expires = '2020-01-01'; });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /expired/);
});

test('clock seam: expiry is a pure function of an injected date', () => {
  assert.equal(isExpired('2020-01-01', '2026-12-12'), true);
  assert.equal(isExpired('2027-01-15', '2026-12-12'), false);
  assert.equal(isExpired('2026-12-12', '2026-12-12'), false);
});

test('regression: inherited TRIVY_TODAY cannot bypass expiry in CI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trivy-clock-'));
  const policyPath = join(dir, 'al.json');
  const policy = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
  policy.expires = '2020-01-01';
  writeFileSync(policyPath, JSON.stringify(policy));
  const scanPath = join(dir, 'scan.json');
  writeFileSync(scanPath, JSON.stringify(baseScan([LISTED])));
  const r = spawnSync(
    process.execPath,
    [SCRIPT, scanPath, '--allowlist', policyPath, '--image', 'faltu-monolith'],
    {
      encoding: 'utf8',
      env: { ...process.env, TRIVY_TODAY: '2019-01-01', CI: 'true', GITHUB_ACTIONS: 'true' },
    },
  );
  rmSync(dir, { recursive: true, force: true });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /expired/);
});

test('regression: inherited TRIVY_TODAY cannot bypass individual exception expiry in CI', () => {
  const r = runWithPolicy(baseScan([LISTED]), (policy) => {
    // Fixture only: keep the global policy valid to exercise the entry check.
    policy.expires = '9999-12-31';
    const entries = policy.exceptions.filter((e) =>
      e.cve === LISTED.VulnerabilityID &&
      e.package === LISTED.PkgName &&
      e.images.includes('faltu-monolith') &&
      e.versions.includes(LISTED.InstalledVersion));
    assert.equal(entries.length, 1, 'expected exactly one matching fixture exception');
    entries[0].expires = '2020-01-01';
  }, { TRIVY_TODAY: '2019-01-01', CI: 'true', GITHUB_ACTIONS: 'true' });
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.match(r.stderr, /exception expired/);
});

test('negative: impossible calendar dates fail closed', () => {
  const globalDate = runWithPolicy(baseScan([LISTED]), (policy) => { policy.expires = '2026-02-30'; });
  assert.notEqual(globalDate.status, 0);
  assert.match(globalDate.stderr, /valid YYYY-MM-DD/);

  const exceptionDate = runWithPolicy(baseScan([LISTED]), (policy) => {
    policy.exceptions[0].expires = '2026-13-01';
  });
  assert.notEqual(exceptionDate.status, 0);
  assert.match(exceptionDate.stderr, /bad exception expiry/);
});

test('negative: malformed Results entries fail closed', () => {
  const nullResult = run({ SchemaVersion: 2, ArtifactName: 'faltu-monolith', Results: [null] }, { image: 'faltu-monolith' });
  assert.notEqual(nullResult.status, 0);
  assert.match(nullResult.stderr, /invalid scan Results entry/);

  const noTarget = run({ SchemaVersion: 2, ArtifactName: 'faltu-monolith', Results: [{}] }, { image: 'faltu-monolith' });
  assert.notEqual(noTarget.status, 0);
  assert.match(noTarget.stderr, /missing Target/);

  const badVulns = run(
    { SchemaVersion: 2, ArtifactName: 'faltu-monolith', Results: [{ Target: 'x', Vulnerabilities: {} }] },
    { image: 'faltu-monolith' },
  );
  assert.notEqual(badVulns.status, 0);
  assert.match(badVulns.stderr, /Vulnerabilities must be an array/);
});

test('negative: invalid or missing severity fails closed instead of being skipped', () => {
  const invalid = run(baseScan([{ ...LISTED, Severity: 'SEVERE' }]), { image: 'faltu-monolith' });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /invalid\/missing Severity/);

  const { Severity: _omitted, ...noSeverity } = LISTED;
  const missing = run(baseScan([noSeverity]), { image: 'faltu-monolith' });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /invalid\/missing Severity/);
});

test('negative: HIGH/CRITICAL findings missing identity fields fail closed', () => {
  const noPackage = run(baseScan([{ ...LISTED, PkgName: '' }]), { image: 'faltu-monolith' });
  assert.notEqual(noPackage.status, 0);
  assert.match(noPackage.stderr, /missing PkgName/);

  const noVersion = run(baseScan([{ ...LISTED, InstalledVersion: undefined }]), { image: 'faltu-monolith' });
  assert.notEqual(noVersion.status, 0);
  assert.match(noVersion.stderr, /missing InstalledVersion/);
});

test('negative: scan image identity must match --image', () => {
  const r = run(baseScan([LISTED], 'other-image:scan'), { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /image identity mismatch/);
});

test('positive: scan artifact tag is compatible with the policy image name', () => {
  const r = run(baseScan([LISTED], 'faltu-monolith:scan'), { image: 'faltu-monolith' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('negative: a non-Trivy/empty report is not treated as a clean scan', () => {
  const r = run({}, { image: 'faltu-monolith' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Results must be an array/);
});

test('negative: artifact identity is required even when --image is supplied', () => {
  const r = run(
    { SchemaVersion: 2, Results: [{ Target: 'x', Class: 'os-pkgs', Vulnerabilities: [] }] },
    { image: 'faltu-monolith' },
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ArtifactName missing/);
});

test('negative: a scan with no os-pkgs result fails closed', () => {
  const r = run(
    {
      SchemaVersion: 2,
      ArtifactName: 'faltu-monolith',
      Results: [{ Target: 'app', Class: 'lang-pkgs', Type: 'npm', Vulnerabilities: [] }],
    },
    { image: 'faltu-monolith' },
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no os-pkgs result/);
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

test('positive: a real Trivy report for a clean image passes', () => {
  const r = run(
    {
      SchemaVersion: 2,
      ArtifactName: 'faltu-monolith:scan',
      Results: [{ Target: 'faltu-monolith (debian 13.8)', Class: 'os-pkgs', Type: 'debian', Packages: [] }],
    },
    { image: 'faltu-monolith' },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
