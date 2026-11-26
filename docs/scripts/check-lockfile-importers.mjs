#!/usr/bin/env node
/**
 * Validate the source-declared dependency specifiers against pnpm-lock.yaml
 * importer entries. This is a fast, offline drift guard, NOT a replacement for
 * pnpm install --frozen-lockfile or an advisory/dependency scan.
 *
 * The importer section uses a deliberately narrow, indentation-based parser:
 * keys come from this repo's pnpm v10 generated lockfile format. Do not parse
 * package resolutions or infer dependency compatibility here.
 */
function unquote(value) {
  const text = value.trim();
  if (
    (text.startsWith("'") && text.endsWith("'")) ||
    (text.startsWith('"') && text.endsWith('"'))
  ) return text.slice(1, -1);
  return text;
}

export function parseLockfileImporters(source) {
  const importers = new Map();
  let inside = false;
  let importer = null;
  let dependencySection = null;
  let dependency = null;

  for (const line of source.split(/\r?\n/)) {
    if (line === 'importers:') {
      inside = true;
      continue;
    }
    if (!inside) continue;
    if (/^\S/.test(line)) break; // packages:, snapshots:, or another root key

    const top = line.match(/^  ([^\s:][^:]*):\s*(?:\{\})?\s*$/);
    if (top) {
      importer = new Map();
      importers.set(unquote(top[1]), importer);
      dependencySection = null;
      dependency = null;
      continue;
    }
    if (!importer) continue;

    const section = line.match(/^    (dependencies|devDependencies|optionalDependencies):\s*$/);
    if (section) {
      dependencySection = section[1];
      dependency = null;
      continue;
    }
    if (/^    \S/.test(line)) {
      dependencySection = null;
      dependency = null;
      continue;
    }
    if (!dependencySection) continue;

    const name = line.match(/^      (.+):\s*$/);
    if (name) {
      dependency = unquote(name[1]);
      continue;
    }
    const specifier = line.match(/^        specifier:\s*(.+?)\s*$/);
    if (dependency && specifier) importer.set(dependencySection + '/' + dependency, unquote(specifier[1]));
  }
  return importers;
}

export function findLockfileSpecifierMismatches(manifests, lockText) {
  const importers = parseLockfileImporters(lockText);
  const issues = [];
  const sections = ['dependencies', 'devDependencies', 'optionalDependencies'];
  for (const { rel, pkg } of manifests) {
    const declared = new Map();
    for (const section of sections) {
      for (const [dependency, requested] of Object.entries(pkg[section] ?? {})) {
        declared.set(section + '/' + dependency, requested);
      }
    }
    const imported = importers.get(rel);
    if (!imported) {
      issues.push(rel + ': missing pnpm-lock.yaml importer');
      continue;
    }
    for (const [key, requested] of declared) {
      if (typeof requested !== 'string') continue;
      const locked = imported.get(key);
      if (locked !== requested) {
        issues.push(
          rel + ': ' + key.slice(key.indexOf('/') + 1) + ' manifest=' +
          JSON.stringify(requested) + ' lock=' + JSON.stringify(locked ?? null),
        );
      }
    }
    for (const [key, locked] of imported) {
      // pnpm can materialize declared peers in the dependency section.
      const isAutoPeer = key.startsWith('dependencies/') &&
        Object.hasOwn(pkg.peerDependencies ?? {}, key.slice('dependencies/'.length));
      if (!declared.has(key) && !isAutoPeer) {
        issues.push(rel + ': ' + key + ' manifest=null lock=' + JSON.stringify(locked));
      }
    }
  }
  return issues;
}
