import { describe, expect, it } from 'vitest';
import {
  findLockfileSpecifierMismatches,
  parseLockfileImporters,
} from './check-lockfile-importers.mjs';

const lock = [
  "lockfileVersion: '9.0'",
  '',
  'importers:',
  '',
  '  .:',
  '    dependencies:',
  "      '@faltu/utils':",
  '        specifier: workspace:*',
  '        version: link:packages/utils',
  '    devDependencies:',
  '      vite:',
  '        specifier: ^6.3.5',
  '        version: 6.4.3',
  '',
  '  apps/buyer-mobile:',
  '    dependencies:',
  '      react:',
  '        specifier: 19.3.0',
  '        version: 19.3.0',
  '    optionalDependencies:',
  "      'react-dom':",
  "        specifier: '19.3.0'",
  '        version: 19.3.0',
  '',
  'packages:',
  '  vite@6.4.3: {}',
  '',
].join('\n');

const good = [
  { rel: '.', pkg: {
    dependencies: { '@faltu/utils': 'workspace:*' },
    devDependencies: { vite: '^6.3.5' },
  } },
  { rel: 'apps/buyer-mobile', pkg: {
    dependencies: { react: '19.3.0' },
    optionalDependencies: { 'react-dom': '19.3.0' },
  } },
];

describe('frozen-lockfile importer drift guard', () => {
  it('matches workspace dependencies, quoted names, optional dependencies and root importer', () => {
    expect(findLockfileSpecifierMismatches(good, lock)).toEqual([]);
    expect(parseLockfileImporters(lock).size).toBe(2);
  });

  it('reports a stale manifest instead of using the resolved package version', () => {
    const changed = [{ rel: 'apps/buyer-mobile', pkg: {
      dependencies: { react: '19.3.1' },
      optionalDependencies: { 'react-dom': '19.3.0' },
    } }];
    expect(findLockfileSpecifierMismatches(changed, lock)).toEqual([
      'apps/buyer-mobile: react manifest="19.3.1" lock="19.3.0"',
    ]);
  });

  it('reports a missing dependency and importer without silently passing', () => {
    const changed = [
      { rel: '.', pkg: { ...good[0].pkg, dependencies: { ...good[0].pkg.dependencies, missing: '^1.0.0' } } },
      { rel: 'apps/absent', pkg: { dependencies: {} } },
    ];
    expect(findLockfileSpecifierMismatches(changed, lock)).toEqual([
      '.: missing manifest="^1.0.0" lock=null',
      'apps/absent: missing pnpm-lock.yaml importer',
    ]);
  });

  it('requires an exact specifier, including ranges (not just a semver-compatible version)', () => {
    expect(findLockfileSpecifierMismatches([
      { rel: '.', pkg: { ...good[0].pkg, devDependencies: { vite: '^8.3.8' } } },
    ], lock)).toEqual(['.: vite manifest="^8.3.8" lock="^6.3.5"']);
  });
  it('reports a removed dependency still present in the lockfile', () => {
    expect(findLockfileSpecifierMismatches([
      { rel: '.', pkg: { dependencies: good[0].pkg.dependencies } },
    ], lock)).toEqual(['.: devDependencies/vite manifest=null lock="^6.3.5"']);
  });

  it('reports a dependency moved to a different section', () => {
    expect(findLockfileSpecifierMismatches([
      { rel: '.', pkg: { dependencies: { ...good[0].pkg.dependencies, vite: '^6.3.5' } } },
    ], lock)).toEqual([
      '.: vite manifest="^6.3.5" lock=null',
      '.: devDependencies/vite manifest=null lock="^6.3.5"',
    ]);
  });

  it('accepts a generated empty importer', () => {
    expect(findLockfileSpecifierMismatches([
      { rel: '.', pkg: {} },
    ], 'importers:\n  .: {}\npackages:\n')).toEqual([]);
  });

  it('allows pnpm auto-installed declared peers', () => {
    expect(findLockfileSpecifierMismatches([
      { rel: '.', pkg: { peerDependencies: { '@faltu/utils': '*' }, devDependencies: good[0].pkg.devDependencies } },
    ], lock)).toEqual([]);
  });
});
