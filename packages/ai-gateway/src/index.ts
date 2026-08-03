/**
 * AI Gateway (Roadmap 2.5) — central LLM access layer.
 * Core interface < 20 lines; provider abstraction, model routing,
 * semantic caching (Redis), per-feature cost tracking with hard budgets.
 */

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface ProviderComplete {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
}

/** Provider abstraction — swap OpenAI/Anthropic/Ollama without code changes. */
export interface LlmProvider {
  readonly id: string;
  complete(messages: ChatMessage[]): Promise<ProviderComplete>;
}

export interface CacheKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface GatewayConfig {
  providers: LlmProvider[];
  /** feature → provider id (model routing: cheap for simple, frontier for complex). */
  routing?: Record<string, string>;
  /** default provider id when routing misses. */
  defaultProviderId?: string;
  /** Semantic cache (Redis); absent = no cache. */
  cacheKv?: CacheKv;
  /** cache TTL seconds. */
  cacheTtlSeconds?: number;
  /** per-feature hard budget in paisa; exceeded calls throw BudgetExceededError. */
  budgetPaisa?: Record<string, number>;
}

export interface GenerateInput {
  feature: string;
  messages: ChatMessage[];
  /** normalize() output is the semantic-cache key; omit to skip caching. */
  cacheKey?: string;
}

export interface GenerateResult {
  text: string;
  provider: string;
  costPaisa: number;
  cached: boolean;
  usage: { inputTokens: number; outputTokens: number };
}

/** USD→paisa at demo rates: $1 = 1000 tokens ≈ ₹1 (1 paisa per 10 tokens, rounded). */
export const TOKEN_COST_PAISA = 0.1;

export class BudgetExceededError extends Error {
  constructor(feature: string, spentPaisa: number, budgetPaisa: number) {
    super(`AI budget exceeded for ${feature}: ${spentPaisa}p > ${budgetPaisa}p`);
    this.name = 'BudgetExceededError';
  }
}

export class AiGateway {  private readonly providers: Map<string, LlmProvider>;
  private readonly routing: Record<string, string>;
  private readonly defaultProviderId: string;
  private readonly cacheKv?: CacheKv;
  private readonly cacheTtlSeconds: number;
  private readonly budgetPaisa: Record<string, number>;
  /** per-feature running spend (paisa), in-memory; Redis-backed variant is an upgrade path. */
  private readonly spendPaisa = new Map<string, number>();

  constructor(cfg: GatewayConfig) {
    this.providers = new Map(cfg.providers.map((p) => [p.id, p]));
    this.routing = cfg.routing ?? {};
    this.defaultProviderId =
      cfg.defaultProviderId ?? cfg.providers[0]?.id ?? 'mock';
    this.cacheKv = cfg.cacheKv;
    this.cacheTtlSeconds = cfg.cacheTtlSeconds ?? 3600;
    this.budgetPaisa = cfg.budgetPaisa ?? {};
  }

  providerFor(feature: string): LlmProvider {
    const id = this.routing[feature] ?? this.defaultProviderId;
    const p = this.providers.get(id);
    if (!p) throw new Error(`AI provider not registered: ${id}`);
    return p;
  }

  /** normalized cache key: feature + message roles/content (whitespace-stripped). */
  static normalizeCacheKey(feature: string, messages: ChatMessage[]): string {
    const body = messages
    .map((m) => `${m.role}:${m.content.replace(/\s+/g, ' ').trim()}`)
    .join('|');
    return `${feature}:${body}`;
  }

  async generate(input: GenerateInput): Promise<GenerateResult> {
    const provider = this.providerFor(input.feature);
    const key = input.cacheKey ?? AiGateway.normalizeCacheKey(input.feature, input.messages);
    if (this.cacheKv) {
      const hit = await this.cacheKv.get(key);
      if (hit !== null) {
        return { ...(JSON.parse(hit) as GenerateResult), cached: true };
      }
    }
    const out = await provider.complete(input.messages);
    const costPaisa = Math.max(
      1,
      Math.round((out.usage.inputTokens + out.usage.outputTokens) * TOKEN_COST_PAISA),
    );
    const spent = (this.spendPaisa.get(input.feature) ?? 0) + costPaisa;
    const budget = this.budgetPaisa[input.feature];
    if (budget !== undefined && spent > budget) {
      throw new BudgetExceededError(input.feature, spent, budget);
    }
    this.spendPaisa.set(input.feature, spent);
    const result: GenerateResult = {
      text: out.text,
      provider: provider.id,
      costPaisa,
      cached: false,
      usage: out.usage,
    };
    if (this.cacheKv) {
      await this.cacheKv.set(key, JSON.stringify(result), this.cacheTtlSeconds).catch(() => undefined);
    }
    return result;
  }

  spend(feature: string): number {
    return this.spendPaisa.get(feature) ?? 0;
  }
}

export { MockProvider, OllamaProvider } from './providers.js';
