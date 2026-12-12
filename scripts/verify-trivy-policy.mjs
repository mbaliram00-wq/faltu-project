#!/usr/bin/env node
/**
 * Fail-closed policy check for the Docker Trivy HIGH exception.
 *
 * Reads a Trivy JSON scan result and the scoped allowlist, and exits non-zero
 * unless EVERY finding is either:
 *   - below HIGH severity, or
 *   - an explicitly approved, unexpired, non-fixable, exactly-scoped exception.
 *
 * CRITICAL findings always fail. Newly fixable HIGH findings always fail.
 * Unlisted HIGH findings always fail. Expired exceptions always fail.
 * Missing/invalid scan results or allowlist always fail (fail closed).
 */
import { readFileSync } from 'node:fs';

function fail(msg) {
  console.error(`trivy-policy: FAIL — ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { file: null, allowlist: 'scripts/trivy-exception-allowlist.json', image: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allowlist') args.allowlist = argv[++i];
    else if (a === '--image') args.image = argv[++i];
    else if (!args.file) args.file = a;
    else fail(`unexpected argument: ${a}`);
  }
  if (!args.file) fail('usage: verify-trivy-policy.mjs <trivy.json> [--allowlist <path>] [--image <name>]');
  return args;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function leDate(a, b) { return a <= b; }

/** Strict calendar date (YYYY-MM-DD), not just a matching shape. */
function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Registry/tag/digest-independent image name for identity comparison. */
function imageBase(ref) {
  const noDigest = String(ref).split('@')[0];
  const slash = noDigest.lastIndexOf('/');
  const colon = noDigest.lastIndexOf(':');
  return colon > slash ? noDigest.slice(0, colon) : noDigest;
}

const args = parseArgs(process.argv.slice(2));

let scan;
try {
  scan = JSON.parse(readFileSync(args.file, 'utf8'));
} catch (e) {
  fail(`cannot read/parse scan file ${args.file}: ${e.message}`);
}

let policy;
try {
  policy = JSON.parse(readFileSync(args.allowlist, 'utf8'));
} catch (e) {
  fail(`cannot read/parse allowlist ${args.allowlist}: ${e.message}`);
}

// Validate allowlist schema (fail closed).
if (!policy || typeof policy !== 'object') fail('allowlist is not an object');
if (!isISODate(policy.expires)) fail('allowlist.expires must be a valid YYYY-MM-DD date');
if (!Array.isArray(policy.exceptions)) fail('allowlist.exceptions must be an array');
for (const e of policy.exceptions) {
  if (!e || typeof e !== 'object') fail('invalid exception entry');
  if (typeof e.cve !== 'string' || !/^CVE-\d{4}-\d+$/.test(e.cve)) fail(`bad cve: ${e.cve}`);
  if (typeof e.package !== 'string' || !e.package) fail(`bad package for ${e.cve}`);
  if (!Array.isArray(e.images) || e.images.length === 0) fail(`bad images for ${e.cve}`);
  if (!Array.isArray(e.versions) || e.versions.length === 0) fail(`bad versions for ${e.cve}`);
  if (e.severity !== 'HIGH') fail(`exception severity must be HIGH: ${e.cve}`);
  if (e.expires !== undefined && !isISODate(e.expires)) fail(`bad exception expiry for ${e.cve}: ${e.expires}`);
}

// Global expiry. TRIVY_TODAY is a test seam; CI uses the real date.
if (process.env.TRIVY_TODAY !== undefined && !isISODate(process.env.TRIVY_TODAY)) {
  fail('TRIVY_TODAY must be a valid YYYY-MM-DD date');
}
const now = process.env.TRIVY_TODAY || todayISO();
if (!leDate(now, policy.expires)) fail(`allowlist expired on ${policy.expires} (today ${now})`);

// Validate scan shape. A real Trivy JSON report always carries SchemaVersion 2
// and the scanned artifact's identity; without them an empty Results array is
// an unavailable/failed scan, not a clean image.
if (!scan || typeof scan !== 'object' || Array.isArray(scan)) fail('scan is not an object');
if (!Array.isArray(scan.Results)) fail('scan.Results must be an array (fail closed on unavailable scan)');
if (scan.SchemaVersion !== 2) fail(`scan.SchemaVersion must be 2 (got ${JSON.stringify(scan.SchemaVersion)})`);
const reportImage = scan.ArtifactName;
if (typeof reportImage !== 'string' || !reportImage) fail('scan ArtifactName missing (not a Trivy report)');
if (args.image && imageBase(args.image) !== imageBase(reportImage)) {
  fail(`image identity mismatch: scan is ${reportImage}, policy expects ${args.image}`);
}
const image = args.image ? String(args.image) : imageBase(reportImage);
const KNOWN_SEVERITIES = new Set(['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

const index = new Map();
for (const e of policy.exceptions) {
  for (const img of e.images) {
    for (const v of e.versions) {
      index.set(`${e.cve}|${e.package}|${img}|${v}`, e);
    }
  }
}

const findings = [];
for (const r of scan.Results) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) fail('invalid scan Results entry');
  if (typeof r.Target !== 'string' || !r.Target) fail('scan Results entry missing Target');
  if (r.Vulnerabilities !== undefined && r.Vulnerabilities !== null && !Array.isArray(r.Vulnerabilities)) {
    fail(`scan Vulnerabilities must be an array for ${r.Target}`);
  }
  for (const v of (r.Vulnerabilities || [])) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`invalid vulnerability entry for ${r.Target}`);
    const sev = typeof v.Severity === 'string' ? v.Severity.toUpperCase() : '';
    if (!KNOWN_SEVERITIES.has(sev)) {
      fail(`invalid/missing Severity ${JSON.stringify(v.Severity)} for ${v.VulnerabilityID ?? 'unknown'} (${r.Target})`);
    }
    if (sev === 'HIGH' || sev === 'CRITICAL') {
      for (const field of ['VulnerabilityID', 'PkgName', 'InstalledVersion']) {
        if (typeof v[field] !== 'string' || !v[field]) {
          fail(`${sev} finding missing ${field} (${r.Target})`);
        }
      }
    }
    findings.push({ target: r.Target, ...v });
  }
}

// Liveness: an image scan that inspected no OS packages is a failed or
// incomplete scan, not a clean image. Fail closed instead of reporting green.
if (!scan.Results.some((r) => r.Class === 'os-pkgs')) {
  fail('scan contains no os-pkgs result (image packages were not scanned)');
}

let violations = 0;
for (const f of findings) {
  const sev = String(f.Severity || '').toUpperCase();
  if (sev !== 'HIGH' && sev !== 'CRITICAL') continue;
  const img = image || (f.target ? String(f.target).split(':')[0] : null);

  // CRITICAL is never allowed.
  if (sev === 'CRITICAL') {
    console.error(`trivy-policy: CRITICAL not allowed — ${f.VulnerabilityID} ${f.PkgName}@${f.InstalledVersion} (image ${img})`);
    violations++;
    continue;
  }

  // Newly fixable HIGH always fails. Treat '-', 'none', empty as 'no fix'.
  const fixed = String(f.FixedVersion || '').trim();
  if (fixed !== '' && fixed !== '-' && fixed.toLowerCase() !== 'none') {
    console.error(`trivy-policy: fixable HIGH not allowed — ${f.VulnerabilityID} ${f.PkgName}@${f.InstalledVersion} fixed in ${f.FixedVersion}`);
    violations++;
    continue;
  }

  // Must be an approved, scoped, unexpired exception.
  const key = `${f.VulnerabilityID}|${f.PkgName}|${img}|${f.InstalledVersion}`;
  const ex = index.get(key);
  if (!ex) {
    console.error(`trivy-policy: unlisted HIGH not allowed — ${f.VulnerabilityID} ${f.PkgName}@${f.InstalledVersion} (image ${img})`);
    violations++;
    continue;
  }
  if (ex.expires && !leDate(now, ex.expires)) {
    console.error(`trivy-policy: exception expired — ${f.VulnerabilityID}`);
    violations++;
    continue;
  }
}

if (violations > 0) {
  console.error(`trivy-policy: ${violations} violation(s)`);
  process.exit(1);
}
console.log(`trivy-policy: OK — ${findings.length} findings checked, ${findings.filter(f=>String(f.Severity).toUpperCase()==='HIGH'||String(f.Severity).toUpperCase()==='CRITICAL').length} HIGH/CRITICAL all covered by approved exceptions (expiry ${policy.expires}).`);
