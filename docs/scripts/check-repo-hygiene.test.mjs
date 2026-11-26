import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findTrackedHygieneViolations } from './check-repo-hygiene.mjs';

describe('tracked repository hygiene', () => {
  it('rejects root screenshots, generated outputs, temporary files and secret environment files', () => {
    const files = [
      'home-quick-commerce.png',
      'apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk',
      'apps/buyer-mobile/.expo/devices.json',
      'packages/modules/catalog/dist/index.js',
      'coverage/coverage-summary.json',
      'test-results.xml',
      'src/old.ts.orig',
      'src/cache.tsbuildinfo',
      '.env',
      '.env.staging',
      'apps/restaurant-mobile/.env.local',
      'Thumbs.db',
    ];
    expect(findTrackedHygieneViolations(files).map(({ path }) => path)).toEqual([...files].sort((a, b) => a.localeCompare(b)));
  });

  it('preserves documentation evidence, native Gradle input, migration history and safe examples', () => {
    const allowed = [
      'docs/assets/buyer-mobile-shots/home.png',
      '.agents/skills/archify/assets/template.html',
      'apps/buyer-mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.webp',
      'apps/buyer-mobile/android/gradle/wrapper/gradle-wrapper.jar',
      'packages/db/prisma/migrations-baseline/20261025150000_baseline_schema/migration.sql',
      'docs/openapi.json',
      'pnpm-lock.yaml',
      '.env.example',
      '.env.production.example',
      '.env.staging.example',
      'docs/audit/lessons-ledger.md',
    ];
    expect(findTrackedHygieneViolations(allowed)).toEqual([]);
  });


  it('keeps agent archives and audit screenshots outside backend Docker images, but preserves API specs', () => {
    const patterns = readFileSync(new URL('../../.dockerignore', import.meta.url), 'utf8')
      .split(/\r?\n/);
    for (const dir of ['.agents/', '.opencode/', '.github/', 'docs/assets/', 'docs/audit/', 'docs/research/']) {
      expect(patterns).toContain(dir);
    }
    expect(patterns).not.toContain('docs/');
    expect(patterns).not.toContain('docs/openapi.json');
    expect(patterns).not.toContain('docs/openapi.yml');
  });

  it('rejects temporary PR exports and app TSX matrices without banning curated patches', () => {
    const files = ['pr338.patch', 'pr339.patch', 'pr351.patch', 'apps/buyer-mobile/tsx-matrix.txt'];
    expect(findTrackedHygieneViolations(files).map(({ path }) => path)).toEqual([...files].sort((a, b) => a.localeCompare(b)));
    expect(findTrackedHygieneViolations(['.\\pr42.patch', 'apps\\restaurant-mobile\\tsx-matrix.txt']).map(({ path }) => path))
      .toEqual(['apps/restaurant-mobile/tsx-matrix.txt', 'pr42.patch']);
    expect(findTrackedHygieneViolations([
      'patches/react-native.patch', 'docs/audit/pr338.patch', 'apps/buyer-mobile/README.txt',
      'docs/tsx-matrix.txt', 'pr-guide.patch',
    ])).toEqual([]);
  });

  it('reports deterministic paths and does not modify the input list', () => {
    const paths = ['z.png', 'x.ts.log', 'docs/assets/real.png', 'a.png'];
    const copy = [...paths];
    expect(findTrackedHygieneViolations(paths).map(({ path }) => path)).toEqual(['a.png', 'x.ts.log', 'z.png']);
    expect(paths).toEqual(copy);
  });
});
