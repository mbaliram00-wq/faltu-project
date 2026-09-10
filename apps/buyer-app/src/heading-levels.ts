/**
 * Heading-level validator — skill: "Don't skip heading levels" + "one h1 per
 * page". The consumer collects the headings it intends to render and asks
 * `validateHeadings()` to flag violations. The view-model is intentionally
 * pure; no DOM walking.
 */

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface Heading {
  level: HeadingLevel;
  text: string;
}

export interface HeadingReport {
  ok: boolean;
  issues: string[];
}

export function validateHeadings(headings: readonly Heading[]): HeadingReport {
  const issues: string[] = [];
  const h1Count = headings.filter((h) => h.level === 1).length;
  if (h1Count === 0) issues.push('Missing h1');
  if (h1Count > 1) issues.push(`Found ${h1Count} h1s — only one h1 per page allowed`);
  for (let i = 1; i < headings.length; i++) {
    const prev = headings[i - 1]!;
    const curr = headings[i]!;
    if (curr.level > prev.level + 1) {
      issues.push(`Skipped from h${prev.level} to h${curr.level} at "${curr.text}"`);
    }
  }
  return { ok: issues.length === 0, issues };
}
