#!/usr/bin/env node
/**
 * Monorepo workspace integrity check (Stage 1).
 *
 * Validates package.json conventions for every workspace package:
 * - @faltu/* naming (except root faltu)
 * - private: true, type: module
 * - packages/* libraries have build + exports → dist
 * - client apps depend on @faltu/api-client
 * - domain modules do not depend on sibling modules
 *
 * Exit 0 on success, 1 on failure. No external deps.
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLockfileSpecifierMismatches } from './check-lockfile-importers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

let failures = 0;
let passes = 0;

function fail(msg) {
  console.error(`  FAIL  ${msg}`);
  failures += 1;
}

function pass(msg) {
  console.log(`  PASS  ${msg}`);
  passes += 1;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Expand workspace globs used in pnpm-workspace.yaml (fixed Stage 1 set). */
function discoverPackages() {
  const found = [];

  function addIfPkg(dir) {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      found.push({ dir, pkgPath, rel: relative(ROOT, dir) || '.' });
    }
  }

  addIfPkg(ROOT);

  // Discover every app package from the filesystem instead of maintaining
  // a partial app-name allowlist. New apps and older role-specific apps must
  // receive the same integrity checks without editing this script again.
  for (const name of readdirSync(join(ROOT, 'apps'))) {
    const p = join(ROOT, 'apps', name);
    if (!statSync(p).isDirectory()) continue;

    if (name === 'backend') {
      for (const backendName of readdirSync(p)) {
        const backendDir = join(p, backendName);
        if (statSync(backendDir).isDirectory()) addIfPkg(backendDir);
      }
      continue;
    }

    addIfPkg(p);
  }

  for (const name of readdirSync(join(ROOT, 'packages'))) {
    if (name === 'modules') continue;
    addIfPkg(join(ROOT, 'packages', name));
  }

  for (const name of readdirSync(join(ROOT, 'packages/modules'))) {
    addIfPkg(join(ROOT, 'packages/modules', name));
  }

  return found.sort((a, b) => a.rel.localeCompare(b.rel));
}

function isLibrary(rel) {
  return rel.startsWith('packages/') && !rel.includes('node_modules');
}

function isClientApp(rel) {
  return rel.startsWith('apps/') && !rel.startsWith('apps/backend/');
}

function isDomainModule(rel) {
  return rel.startsWith('packages/modules/');
}

/** True if any export path string contains dist/ (supports subpath-only maps like @faltu/utils). */
function exportsPointAtDist(exp) {
  if (typeof exp === 'string') return exp.includes('dist');
  if (!exp || typeof exp !== 'object') return false;
  return Object.values(exp).some((v) => {
    if (typeof v === 'string') return v.includes('dist');
    if (v && typeof v === 'object') {
      return Object.values(v).some((x) => typeof x === 'string' && x.includes('dist'));
    }
    return false;
  });
}

function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Faltu Workspace Integrity Check');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');

  const packages = discoverPackages();
  if (packages.length < 5) {
    fail(`Expected multiple workspace packages, found ${packages.length}`);
    process.exit(1);
  }
  pass(`Discovered ${packages.length} package.json roots`);

  const names = new Map();
  const moduleNames = [];
  const manifests = [];

  console.log('');
  console.log('▸ Package conventions...');

  for (const { pkgPath, rel } of packages) {
    let pkg;
    try {
      pkg = readJson(pkgPath);
    } catch (e) {
      fail(`${rel}: invalid package.json (${e.message})`);
      continue;
    }

    manifests.push({ rel, pkg });

    if (!pkg.name) {
      fail(`${rel}: missing name`);
      continue;
    }

    if (names.has(pkg.name)) {
      fail(`${rel}: duplicate name ${pkg.name} (also ${names.get(pkg.name)})`);
    } else {
      names.set(pkg.name, rel);
    }

    if (rel === '.') {
      if (pkg.name !== 'faltu') fail(`root name must be faltu, got ${pkg.name}`);
      else pass(`root package name faltu`);
      continue;
    }

    if (!pkg.name.startsWith('@faltu/')) {
      fail(`${rel}: name must start with @faltu/, got ${pkg.name}`);
    }

    if (pkg.private !== true) {
      fail(`${rel}: private must be true`);
    }

    if (pkg.type !== 'module') {
      fail(`${rel}: type must be "module"`);
    }

    if (isLibrary(rel) || isDomainModule(rel) || isClientApp(rel) || rel.startsWith('apps/backend/')) {
      if (!pkg.scripts?.build) {
        fail(`${rel}: missing scripts.build`);
      }
    }

    if (isLibrary(rel) || isDomainModule(rel)) {
      const exp = pkg.exports;
      if (!exp) {
        fail(`${rel}: libraries must declare exports`);
      } else if (!exportsPointAtDist(exp) && !String(pkg.main ?? '').includes('dist')) {
        fail(`${rel}: exports/main should point at dist/`);
      }
    }

    if (isClientApp(rel)) {
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (!deps['@faltu/api-client']) {
        fail(`${rel}: client app must depend on @faltu/api-client`);
      }
    }

    if (isDomainModule(rel)) {
      moduleNames.push(pkg.name);
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const dep of Object.keys(deps)) {
        if (dep.startsWith('@faltu/modules/') && dep !== pkg.name) {
          fail(`${rel}: domain modules must not depend on sibling modules (${dep})`);
        }
      }
    }
  }

  console.log('');
  console.log('▸ Frozen lockfile importer specifiers...');
  try {
    const issues = findLockfileSpecifierMismatches(
      manifests,
      readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8'),
    );
    for (const issue of issues) fail(issue);
    if (issues.length === 0) pass('all workspace manifest specifiers match pnpm-lock importers');
  } catch (error) {
    fail('unable to validate pnpm-lock importers: ' + String(error));
  }

  console.log('');
  console.log('▸ Expected Stage 1 cores...');
  const required = [
    '@faltu/monolith',
    '@faltu/ws-gateway',
    '@faltu/db',
    '@faltu/types',
    '@faltu/utils',
    '@faltu/api-client',
    '@faltu/modules/order',
    '@faltu/modules/payment',
    '@faltu/modules/inventory',
    '@faltu/modules/notification',
    '@faltu/modules/dispatch',
    '@faltu/modules/catalog',
    '@faltu/modules/cart',
    '@faltu/buyer-app',
  ];
  for (const name of required) {
    if (names.has(name)) pass(`present ${name}`);
    else fail(`missing required package ${name}`);
  }

  console.log('');
  console.log(`  Domain modules: ${moduleNames.sort().join(', ') || '(none)'}`);
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Results:  PASS=${passes}  FAIL=${failures}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  if (failures > 0) {
    console.error('');
    console.error(' ✗ Workspace integrity failed — fix package.json conventions.');
    process.exit(1);
  }
  console.log('');
  console.log(' ✓ Workspace integrity check passed.');
  process.exit(0);
}

main();
