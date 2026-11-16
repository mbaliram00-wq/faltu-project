/**
 * Stage 1 pre-filter: zero-ML deterministic rules (CONTENT_MODERATION.md).
 * The only hard gate in the pipeline — ML scores stay advisory.
 */
import { AppError } from '@faltu/utils/error';
import { evaluateAdminRegexes, type AdminRegexMetricObserver } from './admin-regex.js';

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

/**
 * DB blocklist (exact / regex) — exact rules remain cheap string checks;
 * administrator regex rules run in a bounded worker, never on the API event loop.
 */
export async function blocklistPrefilter(
  text: string,
  entries: { pattern: string; type: string; action?: string | null }[],
  observer?: AdminRegexMetricObserver,
): Promise<RuleHit[]> {
  const hits: RuleHit[] = [];
  const regexEntries = entries.filter((entry) => entry.type === 'regex');

  for (const entry of entries) {
    if (entry.type === 'regex') continue;
    if (text.toLowerCase().includes(entry.pattern.toLowerCase())) {
      hits.push({
        rule: 'blocklist',
        action: entry.action === 'FLAG' ? 'FLAG' : 'BLOCK',
        reason: 'BLOCKLIST',
      });
    }
  }

  if (regexEntries.length === 0) return hits;
  const evaluation = await evaluateAdminRegexes(regexEntries, text, observer);
  if (evaluation.status === 'overloaded') {
    throw new AppError(
      503,
      'MODERATION_CAPACITY',
      'Moderation is temporarily at capacity; retry shortly',
      { retryAfterSec: 3 },
      { 'Retry-After': '3' },
    );
  }
  if (evaluation.status !== 'ok') {
    const reason =
      evaluation.status === 'timeout'
        ? 'MODERATION_REGEX_TIMEOUT'
        : evaluation.status === 'pattern_limit'
          ? 'MODERATION_REGEX_PATTERN_LIMIT'
          : 'MODERATION_REGEX_WORKER_ERROR';
    return [...hits, { rule: 'moderation_regex_guard', action: 'BLOCK', reason }];
  }

  for (let i = 0; i < evaluation.invalid.length; i += 1) {
    hits.push({
      rule: 'blocklist_invalid_regex',
      action: 'BLOCK',
      reason: 'MODERATION_REGEX_INVALID',
    });
  }
  for (const index of evaluation.matched) {
    const entry = regexEntries[index];
    if (!entry) continue;
    hits.push({
      rule: 'blocklist',
      action: entry.action === 'FLAG' ? 'FLAG' : 'BLOCK',
      reason: 'BLOCKLIST',
    });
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

/**
 * Apply admin-configured policy rules in a bounded worker. Invalid legacy
 * patterns and worker guard failures become BLOCKs instead of silently
 * skipping moderation.
 */
export async function rulePrefilter(
  text: string,
  category: string | undefined,
  rules: PolicyRuleView[],
  observer?: AdminRegexMetricObserver,
): Promise<RuleHit[]> {
  const activeRules = rules.filter((rule) => {
    if (!rule.enabled) return false;
    return !rule.excludeCategories?.some(
      (excluded) => excluded && category?.toLowerCase().includes(excluded.toLowerCase()),
    );
  });
  if (activeRules.length === 0) return [];

  const evaluation = await evaluateAdminRegexes(
    activeRules.map((rule) => ({ pattern: rule.pattern })),
    text,
    observer,
  );
  if (evaluation.status === 'overloaded') {
    throw new AppError(
      503,
      'MODERATION_CAPACITY',
      'Moderation is temporarily at capacity; retry shortly',
      { retryAfterSec: 3 },
      { 'Retry-After': '3' },
    );
  }
  if (evaluation.status !== 'ok') {
    const reason =
      evaluation.status === 'timeout'
        ? 'MODERATION_REGEX_TIMEOUT'
        : evaluation.status === 'pattern_limit'
          ? 'MODERATION_REGEX_PATTERN_LIMIT'
          : 'MODERATION_REGEX_WORKER_ERROR';
    return [{ rule: 'moderation_regex_guard', action: 'BLOCK', reason }];
  }

  const hits: RuleHit[] = [];
  for (const index of evaluation.invalid) {
    const rule = activeRules[index];
    if (!rule) continue;
    hits.push({
      rule: rule.name,
      action: 'BLOCK',
      reason: 'MODERATION_REGEX_INVALID',
    });
  }
  for (const index of evaluation.matched) {
    const rule = activeRules[index];
    if (!rule) continue;
    hits.push({
      rule: rule.name,
      action: rule.action === 'FLAG' ? 'FLAG' : 'BLOCK',
      reason: rule.reason ?? 'CUSTOM_RULE',
    });
  }
  return hits;
}
