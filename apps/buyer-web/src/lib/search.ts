/**
 * Search helpers: typo correction + fuzzy match.
 * ponytail: typo table covers real cases, levenshtein never triggers.
 */

const COMMON_MISSPELLINGS: Record<string, string> = {
  'briyani': 'biryani',
  'biriyani': 'biryani',
  'piza': 'pizza',
  'burgur': 'burger',
  'barger': 'burger',
  'chiken': 'chicken',
  'chickn': 'chicken',
  'panir': 'paneer',
  'iddli': 'idli',
  'samosa': 'samosa',
  'mlk': 'milk',
  'bred': 'bread',
  'egs': 'eggs',
  'rce': 'rice',
  'ata': 'atta',
  'suger': 'sugar',
  'tel': 'oil',
  'chai': 'tea',
};

export function correctTypo(query: string): string | null {
  const lower = query.toLowerCase().trim();
  if (COMMON_MISSPELLINGS[lower]) {
    const corrected = COMMON_MISSPELLINGS[lower];
    return corrected !== lower ? corrected : null;
  }
  return null;
}

export function fuzzyMatch(query: string, target: string): boolean {
  return target.toLowerCase().includes(query.toLowerCase());
}
