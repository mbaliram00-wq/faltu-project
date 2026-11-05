/**
 * Per-workspace coverage policy.
 *
 * Keep enforced floors separate from documented exemptions. An exemption is
 * visible in every report and must explain why a meaningful floor cannot yet
 * be enforced; it is not a claim that the app is sufficiently tested.
 */
export const APP_COVERAGE_FLOORS = Object.freeze({
  'buyer-app': 85,
  'delivery-app': 90,
  'ws-gateway': 65,
  monolith: 20,
  'admin-web': 15,
  'buyer-web': 15,
  'manager-web': 15,
  'dark-store-web': 15,
  'picker-web': 15,
  'rider-web': 15,
  'supplier-web': 15,
  'support-web': 15,
});

export const APP_COVERAGE_EXEMPTIONS = Object.freeze({
  'admin-mobile':
    'Native React Native UI is TSX; current V8 coverage includes TypeScript files only. Keep behavioral tests and Expo/Android build checks; add a floor after compatible coverage instrumentation.',
  'buyer-mobile':
    'Native React Native UI and the separate TSX test suite are not represented by the current V8 line-coverage report. Add a floor after compatible instrumentation and a stable baseline.',
  'dark-store-mobile':
    'Native React Native UI is TSX and does not have a comparable app-wide V8 coverage baseline. Keep behavioral tests and Expo/Android build checks.',
  'delivery-mobile':
    'Explicitly excluded from the current V8 coverage include because it is a native Expo shell. Testable rider domain logic is covered in delivery-app; add native coverage only with a compatible instrumenter.',
  'manager-mobile':
    'Native React Native UI is TSX; current V8 coverage does not represent the complete app. Add a floor after compatible instrumentation and a stable baseline.',
  'picker-mobile':
    'Native React Native UI is TSX; current V8 coverage does not represent the complete app. Keep picker workflow tests and native build checks; add a floor after compatible instrumentation.',
  'restaurant-mobile':
    'Native React Native UI is TSX; current V8 coverage does not represent the complete app. Keep partner workflow tests and native build checks.',
  'supplier-mobile':
    'Native React Native UI is TSX; current V8 coverage does not represent the complete app. Add a floor after compatible instrumentation and a stable baseline.',
  'support-mobile':
    'Native React Native UI is TSX; current V8 coverage does not represent the complete app. Keep behavioral tests and native build checks.',
  'restaurant-web':
    'No per-app line floor was previously established. Capture a successful CI coverage artifact before selecting a ratcheting threshold.',
});

const BACKEND_COVERAGE_SCOPES = new Set(['monolith', 'ws-gateway']);

/**
 * Ensure every direct apps/* workspace has exactly one explicit policy
 * disposition and that policy entries do not outlive removed workspaces.
 */
export function getCoveragePolicyGaps(appNames) {
  const knownApps = new Set(appNames);
  const policyApps = new Set([
    ...Object.keys(APP_COVERAGE_FLOORS),
    ...Object.keys(APP_COVERAGE_EXEMPTIONS),
  ]);

  return {
    unclassified: [...knownApps].filter((name) => !policyApps.has(name)).sort(),
    stale: [...policyApps]
      .filter((name) => !knownApps.has(name) && !BACKEND_COVERAGE_SCOPES.has(name))
      .sort(),
  };
}

/**
 * Aggregate v8 coverage by app workspace from absolute or repository-relative
 * paths. Ignore declaration files and non-app packages.
 */
export function aggregateLineCoverage(summary) {
  const result = new Map();

  for (const [file, value] of Object.entries(summary ?? {})) {
    const normalized = String(file).replaceAll(String.fromCharCode(92), '/');
    const marker = normalized.lastIndexOf('/apps/');
    const relativePath =
      marker >= 0
        ? normalized.slice(marker + '/apps/'.length)
        : normalized.startsWith('apps/')
          ? normalized.slice('apps/'.length)
          : null;

    if (!relativePath || relativePath.endsWith('.d.ts')) continue;

    const app = relativePath.startsWith('backend/')
      ? relativePath.split('/')[1]
      : relativePath.split('/')[0];
    const total = value?.lines?.total;
    const covered = value?.lines?.covered;
    if (!Number.isFinite(total) || !Number.isFinite(covered)) continue;

    const current = result.get(app) ?? { total: 0, covered: 0 };
    current.total += total;
    current.covered += covered;
    result.set(app, current);
  }

  return result;
}

export function getLineCoverage(coverageByApp, appName) {
  const stats = coverageByApp.get(appName);
  if (!stats || stats.total <= 0) return null;
  return (100 * stats.covered) / stats.total;
}
