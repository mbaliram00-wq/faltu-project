/**
 * Intent-aware search parser.
 * Extracts structured intent from natural queries like:
 *   "healthy dinner under 300"
 *   "breakfast for 2"
 *   "milk and bread"
 *   "high protein lunch"
 *   "party snacks under 500"
 * Pure; no backend dependency. The consumer maps Intent fields to filter
 * params or ranking weights. Hinglish/Hindi synonyms normalize first
 * (LEXICON) so "doodh" and "milk" hit the same search.
 */

export type MealTime = 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'late-night';
export type DietTag = 'veg' | 'non-veg' | 'vegan' | 'high-protein' | 'low-sugar' | 'low-cal';

export interface SearchIntent {
  /** Free-text remainder; what's left after stripping intents. */
  text: string;
  budgetPaisa: number | null;
  mealTime: MealTime | null;
  diets: DietTag[];
  people: number | null;
}

export interface ShoppingItem {
  text: string;
  qty: number | null;
  unit: string | null;
}

/** Local lexicon only — not a price/stock source. */
const LEXICON: [RegExp, string][] = [
  [/\bcha+[wv]a+l\b|चावल|चउर/gi, 'rice'],
  [/\b(doodh|dudh)\b|दूध/gi, 'milk'],
  [/\b(sarson\s*tel|mustard\s*oil)\b/gi, 'mustard oil'],
  [/\b(tel)\b|तेल/gi, 'oil'],
  [/\b(paneer)\b|पनीर/gi, 'paneer'],
  [/\b(maggi)\b|मैगी/gi, 'maggi'],
  [/\b(atta)\b|आटा/gi, 'atta'],
  [/\b(biryani)\b|बिरयानी/gi, 'biryani'],
];

const BUDGET_RE = /(?:under|below|less than|<=?)\s*₹?\s*(\d+)/i;
// ponytail: paisa = rupee × 100 per ADR-005
const RUPEE_TO_PAISA = 100;
const PEOPLE_RE = /\bfor\s+(\d+)(?:\s+(?:people|persons|ppl|pax))?\b/i;
const TIME_RE = /\b(breakfast|lunch|snacks?|dinner|late\s*-?\s*night|brunch)\b/i;
const DIET_LEXICON: [DietTag, RegExp][] = [
  ['high-protein', /\b(high\s+protein|protein\s+rich|hi\s*protein)\b/i],
  ['low-sugar', /\b(low\s+sugar|no\s+sugar|sugar\s*free)\b/i],
  ['low-cal', /\b(low\s*cal(?:orie)?|diet|light)\b/i],
  ['vegan', /\b(vegan|plant\s*based)\b/i],
  ['veg', /\b(veg(?:etarian)?|pure\s*veg)\b/i],
  ['non-veg', /\b(non\s*-?\s*veg(?:etarian)?|egg|chicken|mutton|fish)\b/i],
];

export function normalizeLexicon(raw: string): string {
  let text = raw;
  for (const [re, canon] of LEXICON) text = text.replace(re, canon);
  return text.replace(/\s+/g, ' ').trim();
}

export function parseSearchIntent(query: string): SearchIntent {
  let text = normalizeLexicon(query.trim());
  let budgetPaisa: number | null = null;
  let mealTime: MealTime | null = null;
  let people: number | null = null;
  const diets: DietTag[] = [];

  const b = text.match(BUDGET_RE);
  if (b) {
    budgetPaisa = Number(b[1]) * RUPEE_TO_PAISA;
    text = text.replace(b[0], '').trim();
  }

  const p = text.match(PEOPLE_RE);
  if (p) {
    people = Number(p[1]);
    text = text.replace(p[0], '').trim();
  }

  const t = text.match(TIME_RE);
  if (t && t[1]) {
    const raw = t[1].toLowerCase().replace(/[\s-]/g, '');
    if (raw === 'breakfast' || raw === 'brunch') mealTime = 'breakfast';
    else if (raw === 'lunch') mealTime = 'lunch';
    else if (raw === 'snack' || raw === 'snacks') mealTime = 'snacks';
    else if (raw === 'dinner') mealTime = 'dinner';
    else if (raw === 'latenight') mealTime = 'late-night';
    text = text.replace(t[0], '').trim();
  }

  for (const [tag, re] of DIET_LEXICON) {
    const m = text.match(re);
    if (m) {
      diets.push(tag);
      text = text.replace(m[0], '').trim();
    }
  }

  text = text.replace(/\s+/g, ' ').trim();
  if (text.endsWith('for') || text.endsWith('under')) text = text.replace(/(for|under)\s*$/i, '').trim();

  return { text, budgetPaisa, mealTime, diets, people };
}

const SPLIT_RE = /\s*(?:,|aur|और|and|&)\s+/i;
const QTY_RE = /^(aadha|आधा|(\d+(?:\.\d+)?))\s*(kilo|kg|litre|liter|ltr|l|gram|g|ml)?\s+/i;

/**
 * Parse a multi-item shopping list ("2 kilo chawal, aadha kilo paneer aur
 * maggi") into per-item records. Returns [] for single-term queries —
 * a list needs at least two parts.
 */
export function parseShoppingList(query: string): ShoppingItem[] {
  const parts = normalizeLexicon(query).split(SPLIT_RE).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  return parts.map((part) => {
    const m = part.match(QTY_RE);
    if (!m) return { text: parseSearchIntent(part).text || part, qty: null, unit: null };
    const qty = m[1] === 'aadha' || m[1] === 'आधा' ? 0.5 : Number(m[2] ?? m[1]);
    const unit = m[3] ? m[3].toLowerCase().replace('kilo', 'kg').replace(/litre|liter|ltr/, 'l') : null;
    const rest = part.slice(m[0].length).trim();
    return { text: parseSearchIntent(rest).text || rest, qty, unit };
  });
}

/** Stable status text the consumer can render in a live region. */
export function intentSummary(intent: SearchIntent): string {
  const parts: string[] = [];
  if (intent.mealTime) parts.push(intent.mealTime);
  if (intent.diets.length) parts.push(intent.diets.join(' + '));
  if (intent.budgetPaisa != null) parts.push(`under ₹${intent.budgetPaisa / 100}`);
  if (intent.people != null) parts.push(`for ${intent.people}`);
  if (intent.text) parts.push(`"${intent.text}"`);
  return parts.length ? parts.join(' · ') : 'Type to search';
}
