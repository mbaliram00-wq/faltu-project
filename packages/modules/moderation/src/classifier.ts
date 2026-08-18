/**
 * Content classification (moderation ML seam, IMPLEMENTATION_STATUS.md):
 * deterministic keyword scoring per class 0..1 + optional LLM intent
 * classification. Advisory only — the prefilter stays the hard gate.
 */

export interface TextClasses {
  abuse: number;
  spam: number;
  harassment: number;
  sexual: number;
}

export type ClassifierIntent = 'spam' | 'abuse' | 'harassment' | 'sexual' | 'other';
export type ClassifierSeverity = 'none' | 'low' | 'medium' | 'high';

export interface LlmClassification {
  intent: ClassifierIntent;
  severity: ClassifierSeverity;
  summary: string;
}

const ABUSE_WORDS = [
  'idiot', 'stupid', 'moron', 'dumb', 'fool', 'jerk', 'bitch', 'bastard',
  'scum', 'trash', 'pathetic', 'worthless', 'loser', 'crap', 'damn', 'pig',
];
const SPAM_WORDS = [
  'buy', 'cheap', 'discount', 'offer', 'deal', 'free', 'win', 'winner',
  'prize', 'cash', 'click', 'subscribe', 'followers', 'viagra', 'lottery',
  'earn', 'urgent', 'guaranteed', 'act now',
];
const HARASSMENT_WORDS = [
  'kill', 'die', 'hurt', 'attack', 'threaten', 'stalk', 'rape', 'murder',
  'torture', 'bomb', 'shoot', 'punch', 'kick', 'assault', 'knife', 'gun',
  'suicide',
];
const SEXUAL_WORDS = [
  'sex', 'porn', 'nude', 'naked', 'cock', 'dick', 'pussy', 'tits',
  'blowjob', 'escort', 'horny', 'slut', 'whore', 'sexy', 'erotic', 'xxx',
  'anal', 'oral',
];

const re = (w: string) => new RegExp(`\\b${w}\\b`);
const ABUSE_RE = ABUSE_WORDS.map(re);
const SPAM_RE = SPAM_WORDS.map(re);
const HARASSMENT_RE = HARASSMENT_WORDS.map(re);
const SEXUAL_RE = SEXUAL_WORDS.map(re);

export function scoreFor(lower: string, patterns: RegExp[]): number {
  let hits = 0;
  for (const p of patterns) if (p.test(lower)) hits++;
  return Math.min(1, hits / 2);
}

/** Deterministic keyword scoring; 2+ hits in a class saturates at 1.0. */
export function classifyText(text: string): TextClasses {
  const lower = text.toLowerCase();
  return {
    abuse: scoreFor(lower, ABUSE_RE),
    spam: scoreFor(lower, SPAM_RE),
    harassment: scoreFor(lower, HARASSMENT_RE),
    sexual: scoreFor(lower, SEXUAL_RE),
  };
}

/** Severity from the top classifier score: >0.6 high, >0.3 medium, >0 low. */
export function severityFromClasses(c: TextClasses): ClassifierSeverity {
  const max = Math.max(c.abuse, c.spam, c.harassment, c.sexual);
  if (max > 0.6) return 'high';
  if (max > 0.3) return 'medium';
  if (max > 0) return 'low';
  return 'none';
}

function topClass(c: TextClasses): { name: Exclude<ClassifierIntent, 'other'>; score: number } {
  const entries: [Exclude<ClassifierIntent, 'other'>, number][] = [
    ['abuse', c.abuse],
    ['spam', c.spam],
    ['harassment', c.harassment],
    ['sexual', c.sexual],
  ];
  return entries.reduce((best, e) => (e[1] > best.score ? { name: e[0], score: e[1] } : best), {
    name: 'spam',
    score: 0,
  } as { name: Exclude<ClassifierIntent, 'other'>; score: number });
}

const LLM_JSON_RE = /\{[^{}]*\}/;
const INTENTS: ClassifierIntent[] = ['spam', 'abuse', 'harassment', 'sexual', 'other'];
const SEVERITIES: ClassifierSeverity[] = ['none', 'low', 'medium', 'high'];

const classifyPrompt = (text: string) =>
  `Classify this user-generated content. Respond with ONLY a JSON object ` +
  `{"intent": "spam|abuse|harassment|sexual|other", "severity": "none|low|medium|high", ` +
  `"summary": "short reason"}. Content: ${text}`;

/**
 * LLM intent classification through the seam; any failure falls back to the
 * deterministic classes (severity from the max class, intent 'other').
 */
export async function llmClassify(
  text: string,
  deps: { llm?: (text: string) => Promise<string> } = {},
): Promise<LlmClassification> {
  if (deps.llm) {
    try {
      const raw = await deps.llm(classifyPrompt(text));
      const match = raw.match(LLM_JSON_RE);
      if (match) {
        const parsed: unknown = JSON.parse(match[0]);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const o = parsed as Record<string, unknown>;
          const intent = o['intent'] as ClassifierIntent;
          const severity = o['severity'] as ClassifierSeverity;
          if (INTENTS.includes(intent) && SEVERITIES.includes(severity)) {
            return {
              intent,
              severity,
              summary: typeof o['summary'] === 'string' ? o['summary'] : '',
            };
          }
        }
      }
    } catch {
      // fall through to deterministic fallback
    }
  }
  const c = classifyText(text);
  const top = topClass(c);
  return {
    intent: 'other',
    severity: severityFromClasses(c),
    summary: top.score > 0 ? `Deterministic: top class ${top.name} (${top.score.toFixed(2)})` : 'No classifier signal',
  };
}
