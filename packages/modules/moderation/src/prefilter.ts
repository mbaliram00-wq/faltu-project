/**
 * Stage 1 pre-filter: zero-ML deterministic rules (CONTENT_MODERATION.md).
 * The only hard gate in the pipeline — ML scores stay advisory.
 */
export type ContentType = 'product_description' | 'review' | 'menu_item' | 'support_ticket';

export const CONTENT_TYPES: ContentType[] = [
  'product_description',
  'review',
  'menu_item',
  'support_ticket',
];

export type Decision = 'ALLOW' | 'FLAG' | 'BLOCK';

export interface RuleHit {
  rule: string;
  action: Decision;
  reason: string;
}

const PHONE_RE = /\b\+?[0-9]{10,15}\b/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const UPI_RE = /\bUPI\s+[0-9a-zA-Z._-]+@[a-zA-Z]{2,}\b/i;
const HTML_RE = /<\s*script[\s>]|onerror\s*=|javascript:\s*/i;
const REPEATED_CHAR_RE = /(.)\1{4,}/;
const REPEATED_WORD_RE = /\b(\w{3,})(\s+\1\b){2,}/i;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;

/** Always-on built-ins: PII leak + injection are BLOCKs on every content type. */
export function builtinPrefilter(text: string): RuleHit[] {
  const hits: RuleHit[] = [];
  if (PHONE_RE.test(text)) hits.push({ rule: 'pii_phone', action: 'BLOCK', reason: 'PII_PHONE' });
  if (EMAIL_RE.test(text)) hits.push({ rule: 'pii_email', action: 'BLOCK', reason: 'PII_EMAIL' });
  if (UPI_RE.test(text)) hits.push({ rule: 'pii_upi', action: 'BLOCK', reason: 'PII_UPI' });
  if (HTML_RE.test(text))
    hits.push({ rule: 'html_injection', action: 'BLOCK', reason: 'HTML_SCRIPT_INJECTION' });
  if (REPEATED_CHAR_RE.test(text) || REPEATED_WORD_RE.test(text))
    hits.push({ rule: 'spam_repeated', action: 'FLAG', reason: 'SPAM_REPEATED_TEXT' });
  const emojiCount = (text.match(EMOJI_RE) ?? []).length;
  if (emojiCount > 5) hits.push({ rule: 'spam_emoji', action: 'FLAG', reason: 'SPAM_EXCESSIVE_EMOJI' });
  return hits;
}

/** DB blocklist (exact / regex) — BLOCK by default, FLAG allowed. */
export function blocklistPrefilter(
  text: string,
  entries: { pattern: string; type: string; action?: string | null }[],
): RuleHit[] {
  const hits: RuleHit[] = [];
  for (const e of entries) {
    if (e.type === 'regex') {
      try {
        if (new RegExp(e.pattern, 'i').test(text)) {
          hits.push({
            rule: 'blocklist',
            action: e.action === 'FLAG' ? 'FLAG' : 'BLOCK',
            reason: 'BLOCKLIST',
          });
        }
      } catch {
        // bad regex entry — ignore, never crash the gate
      }
    } else if (text.toLowerCase().includes(e.pattern.toLowerCase())) {
      hits.push({ rule: 'blocklist', action: e.action === 'FLAG' ? 'FLAG' : 'BLOCK', reason: 'BLOCKLIST' });
    }
  }
  return hits;
}

/** Stage 3 policy engine: category-scoped rules (medical claims, alcohol). */
export function policyPrefilter(text: string, category?: string): RuleHit[] {
  const hits: RuleHit[] = [];
  const medical = /\b(cure|cures|cured|heal|heals|treats|prevents?)\b.*\b(disease|illness|cancer|diabetes|infection)\b/i;
  if (medical.test(text)) {
    hits.push({ rule: 'medical_claim', action: 'BLOCK', reason: 'MEDICAL_CLAIM' });
  }
  const alcohol = /\b(alcohol|beer|whisky|whiskey|vodka|rum|wine)\b/i;
  if (category && !/alcohol|wine|beer|spirit/i.test(category) && alcohol.test(text)) {
    hits.push({ rule: 'alcohol_non_alcohol', action: 'BLOCK', reason: 'ALCOHOL_NON_ALCOHOL' });
  }
  return hits;
}

/** Combine rule hits into one decision: BLOCK wins, then FLAG. */
export function decide(hits: RuleHit[]): { decision: Decision; rule: string | null; reasons: string[] } {
  if (hits.some((h) => h.action === 'BLOCK')) {
    const block = hits.find((h) => h.action === 'BLOCK') as RuleHit;
    return {
      decision: 'BLOCK',
      rule: block.rule,
      reasons: [...new Set(hits.filter((h) => h.action === 'BLOCK').map((h) => h.reason))],
    };
  }
  if (hits.some((h) => h.action === 'FLAG')) {
    const flag = hits.find((h) => h.action === 'FLAG') as RuleHit;
    return {
      decision: 'FLAG',
      rule: flag.rule,
      reasons: [...new Set(hits.filter((h) => h.action === 'FLAG').map((h) => h.reason))],
    };
  }
  return { decision: 'ALLOW', rule: null, reasons: [] };
}

/** Review priority: P0 = hard BLOCK (appeal), P2 = FLAG (24h review SLA). */
export function priorityFor(decision: Decision): string {
  return decision === 'BLOCK' ? 'P0' : 'P2';
}

/** DB-configured policy rule (ModerationRule table) — admin-managed regexes. */
export interface PolicyRuleView {
  id: string;
  name: string;
  pattern: string;
  action: 'BLOCK' | 'FLAG';
  reason: string | null;
  excludeCategories: string[];
  enabled: boolean;
}

/** Apply admin-configured rules: match regex; skip when category is excluded. */
export function rulePrefilter(
  text: string,
  category: string | undefined,
  rules: PolicyRuleView[],
): RuleHit[] {
  const hits: RuleHit[] = [];
  for (const r of rules) {
    if (!r.enabled) continue;
    if (r.excludeCategories?.some((c) => c && category?.toLowerCase().includes(c.toLowerCase()))) {
      continue;
    }
    try {
      if (new RegExp(r.pattern, 'i').test(text)) {
        hits.push({
          rule: r.name,
          action: r.action === 'FLAG' ? 'FLAG' : 'BLOCK',
          reason: r.reason ?? 'CUSTOM_RULE',
        });
      }
    } catch {
      // bad regex rule — never crash the gate
    }
  }
  return hits;
}
