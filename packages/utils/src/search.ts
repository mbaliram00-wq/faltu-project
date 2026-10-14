/**
 * Shared search text helpers (Buyer web + mobile).
 * ponytail: typo table covers real queries; levenshtein never earns its keep.
 */

const COMMON_MISSPELLINGS: Record<string, string> = {
  briyani: 'biryani',
  biriyani: 'biryani',
  piza: 'pizza',
  burgur: 'burger',
  barger: 'burger',
  chiken: 'chicken',
  chickn: 'chicken',
  panir: 'paneer',
  iddli: 'idli',
  mlk: 'milk',
  bred: 'bread',
  egs: 'eggs',
  rce: 'rice',
  ata: 'atta',
  suger: 'sugar',
  tel: 'oil',
  chai: 'tea',
};

/**
 * Correct known misspellings token-wise, preserving whitespace.
 * Returns the query unchanged when no token matches.
 */
export function correctQuery(query: string): string {
  return query
    .split(/(\s+)/)
    .map((part) =>
      /^\s+$/.test(part) ? part : (COMMON_MISSPELLINGS[part.toLowerCase()] ?? part),
    )
    .join('');
}

/** Whole-query typo correction (single token). null = nothing corrected. */
export function correctTypo(query: string): string | null {
  const lower = query.toLowerCase().trim();
  const corrected = COMMON_MISSPELLINGS[lower];
  return corrected && corrected !== lower ? corrected : null;
}

/** Case-insensitive substring match. */
export function fuzzyMatch(query: string, target: string): boolean {
  return target.toLowerCase().includes(query.toLowerCase());
}
