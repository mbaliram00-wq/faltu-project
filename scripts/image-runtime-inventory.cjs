/**
 * Runtime inventory probe. Runs INSIDE a container image; prints JSON.
 *
 *   docker run --rm -i --entrypoint node <image> - < scripts/image-runtime-inventory.cjs
 *
 * Walks the installed node_modules (top level plus the pnpm content store) and
 * the dpkg database. It never reads a lockfile, so the result is exactly what
 * the image ships rather than what the workspace declares.
 */
const fs = require('fs');
const path = require('path');

const NM = '/app/node_modules';

const errors = [];

function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null; // no manifest here
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    errors.push(`${path.relative('/', file)}: invalid JSON (${error.message})`);
    return null;
  }
}

function nativeBinaries(dir) {
  const found = [];
  const walk = (current, depth) => {
    if (depth > 2 || found.length >= 8) return;
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const isNative = entry.isFile() && (entry.name.endsWith('.node') || /\.so(\.|$)/.test(entry.name));
      if (isNative) found.push(path.relative(dir, full));
      else if (entry.isDirectory() && entry.name !== 'node_modules') walk(full, depth + 1);
    }
  };
  walk(dir, 0);
  return found;
}

const packages = new Map();
/** Packages reachable from /app/node_modules directly (not the pnpm store). */
const direct = new Set();

function record(dir, isDirect) {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg || typeof pkg.name !== 'string' || typeof pkg.version !== 'string') return;
  const key = `${pkg.name}@${pkg.version}`;
  if (packages.has(key)) return;
  const binaries = nativeBinaries(dir);
  if (isDirect) direct.add(key);
  packages.set(key, {
    name: pkg.name,
    version: pkg.version,
    native: binaries.length > 0,
    binaries,
    license: typeof pkg.license === 'string' ? pkg.license : undefined,
  });
}

function scanNodeModules(nm, isDirect = false) {
  let entries = [];
  try {
    entries = fs.readdirSync(nm);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    if (entry.startsWith('@')) {
      let scoped = [];
      try {
        scoped = fs.readdirSync(path.join(nm, entry));
      } catch {
        continue;
      }
      for (const sub of scoped) {
        const dir = path.join(nm, entry, sub);
        record(dir, isDirect);
        // A workspace namespace such as @faltu/modules holds package dirs one
        // level deeper and has no manifest of its own.
        const own = readJson(path.join(dir, 'package.json'));
        // A namespace shim (@faltu/modules) has a manifest without a version.
        if (own && typeof own.version === 'string') continue;
        let nested = [];
        try {
          nested = fs.readdirSync(dir);
        } catch {
          continue;
        }
        for (const child of nested) {
          const childDir = path.join(dir, child);
          try {
            if (fs.statSync(childDir).isDirectory()) record(childDir, isDirect);
          } catch {
            /* dangling symlink from a pruned store entry */
          }
        }
      }
    } else {
      record(path.join(nm, entry), isDirect);
    }
  }
}

scanNodeModules(NM, true);
let storeDirs = [];
try {
  storeDirs = fs.readdirSync(path.join(NM, '.pnpm'));
} catch {
  storeDirs = [];
}
for (const dir of storeDirs) scanNodeModules(path.join(NM, '.pnpm', dir, 'node_modules'));

function dpkgPackages() {
  let status = '';
  try {
    status = fs.readFileSync('/var/lib/dpkg/status', 'utf8');
  } catch {
    return [];
  }
  const rows = [];
  for (const block of status.split(/\n\n+/)) {
    const field = (name) => {
      const match = block.match(new RegExp(`^${name}: (.+)$`, 'm'));
      return match ? match[1].trim() : undefined;
    };
    if (field('Status') !== 'install ok installed') continue;
    const name = field('Package');
    const version = field('Version');
    if (!name || !version) continue;
    rows.push({ name, version, arch: field('Architecture') });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function osRelease() {
  try {
    const text = fs.readFileSync('/etc/os-release', 'utf8');
    const value = (key) => (text.match(new RegExp(`^${key}=(.+)$`, 'm')) || [])[1];
    const clean = (v) => (v ? v.replace(/^"|"$/g, '') : undefined);
    return {
      id: clean(value('ID')),
      versionId: clean(value('VERSION_ID')),
      prettyName: clean(value('PRETTY_NAME')),
    };
  } catch {
    return {};
  }
}

process.stdout.write(
  JSON.stringify({
    node: process.version,
    os: osRelease(),
    packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name)),
    direct: [...direct].sort(),
    osPackages: dpkgPackages(),
    errors,
  }),
);
