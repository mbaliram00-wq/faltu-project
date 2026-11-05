export declare const APP_COVERAGE_FLOORS: Readonly<Record<string, number>>;
export declare const APP_COVERAGE_EXEMPTIONS: Readonly<Record<string, string>>;

export declare function getCoveragePolicyGaps(appNames: readonly string[]): {
  unclassified: string[];
  stale: string[];
};

export declare function aggregateLineCoverage(
  summary: Record<string, { lines?: { total?: number; covered?: number } }>,
): Map<string, { total: number; covered: number }>;

export declare function getLineCoverage(
  coverageByApp: Map<string, { total: number; covered: number }>,
  appName: string,
): number | null;
