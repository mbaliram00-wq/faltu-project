/**
 * AI Gateway (Roadmap 2.5) — central LLM access layer.
 * Core interface < 20 lines; provider abstraction, model routing,
 * semantic caching (Redis), per-feature cost tracking with hard budgets,
 * hard timeouts (fail open → degraded), LLM circuit breaker, per-feature
 * per-user rate limits, observability hook.
 */

import { DEGRADED_OUTPUTS, type FeatureName, pickReorderOrder } from './degraded.js';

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

export type BreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CallInfo {
  feature: string;
  provider: string;
  tokens: number;
  latencyMs: number;
  cached: boolean;
  degraded: boolean;
  costPaisa: number;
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
  /** hard request timeout; fail open → degraded output. Default 8000. */
  defaultTimeoutMs?: number;
  /** circuit breaker: opens after failThreshold consecutive failures, probes after cooldownMs. */
  breaker?: { failThreshold?: number; cooldownMs?: number };
  /** per-feature+user token bucket; absent = unlimited. */
  rateLimit?: { capacity?: number; refillPerSec?: number };
  /** per-call observability hook (cost, latency, cache hit, degraded). */
  onCall?: (info: CallInfo) => void;
}

export interface GenerateInput {
  feature: string;
  messages: ChatMessage[];
  /** normalize() output is the semantic-cache key; omit to skip caching. */
  cacheKey?: string;
  /** present → per-feature+user rate limiting applies. */
  user?: { id: string; tier?: 'free' | 'premium' };
  /** per-call timeout override (ms). */
  timeoutMs?: number;
  traceId?: string;
}

export interface GenerateResult {
  text: string;
  provider: string;
  costPaisa: number;
  cached: boolean;
  degraded: boolean;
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

export class RateLimitError extends Error {
  constructor(key: string) {
    super(`AI rate limit exceeded for ${key}`);
    this.name = 'RateLimitError';
  }
}

interface Breaker {
  state: BreakerState;
  failures: number;
  openUntil: number;
  probeInFlight: boolean;
}

export class AiGateway {
  private readonly providers: Map<string, LlmProvider>;
  private readonly routing: Record<string, string>;
  private readonly defaultProviderId: string;
  private readonly cacheKv?: CacheKv;
  private readonly cacheTtlSeconds: number;
  private readonly budgetPaisa: Record<string, number>;
  private readonly defaultTimeoutMs: number;
  private readonly breakerCfg: { failThreshold: number; cooldownMs: number };
  private readonly rateLimit?: { capacity: number; refillPerSec: number };
  private readonly onCall?: (info: CallInfo) => void;
  /** per-feature running spend (paisa), in-memory; Redis-backed variant is an upgrade path. */
  private readonly spendPaisa = new Map<string, number>();
  private readonly breakers = new Map<string, Breaker>();
  private readonly buckets = new Map<string, { tokens: number; lastMs: number }>();

  constructor(cfg: GatewayConfig) {
    this.providers = new Map(cfg.providers.map((p) => [p.id, p]));
    this.routing = cfg.routing ?? {};
    this.defaultProviderId = cfg.defaultProviderId ?? cfg.providers[0]?.id ?? 'mock';
    this.cacheKv = cfg.cacheKv;
    this.cacheTtlSeconds = cfg.cacheTtlSeconds ?? 3600;
    this.budgetPaisa = cfg.budgetPaisa ?? {};
    this.defaultTimeoutMs = cfg.defaultTimeoutMs ?? 8000;
    this.breakerCfg = {
      failThreshold: cfg.breaker?.failThreshold ?? 5,
      cooldownMs: cfg.breaker?.cooldownMs ?? 60_000,
    };
    this.rateLimit = cfg.rateLimit && {
      capacity: cfg.rateLimit.capacity ?? 10,
      refillPerSec: cfg.rateLimit.refillPerSec ?? 1,
    };
    this.onCall = cfg.onCall;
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

  breakerState(providerId: string): BreakerState {
    const b = this.breakers.get(providerId);
    if (!b) return 'CLOSED';
    if (b.state === 'OPEN' && Date.now() >= b.openUntil) return 'HALF_OPEN';
    return b.state;
  }

  private allowCall(providerId: string): boolean {
    const b = this.breakers.get(providerId);
    if (!b || b.state === 'CLOSED') return true;
    if (b.state === 'OPEN') {
      if (Date.now() >= b.openUntil) b.state = 'HALF_OPEN';
      else return false;
    }
    if (b.state === 'HALF_OPEN') {
      if (b.probeInFlight) return false; // one probe at a time
      b.probeInFlight = true;
      return true;
    }
    return false;
  }

  private recordFailure(providerId: string): void {
    const b = this.breakers.get(providerId) ?? {
      state: 'CLOSED' as BreakerState,
      failures: 0,
      openUntil: 0,
      probeInFlight: false,
    };
    b.failures += 1;
    b.probeInFlight = false;
    if (b.state !== 'CLOSED' || b.failures >= this.breakerCfg.failThreshold) {
      b.state = 'OPEN';
      b.openUntil = Date.now() + this.breakerCfg.cooldownMs;
    }
    this.breakers.set(providerId, b);
  }

  private recordSuccess(providerId: string): void {
    this.breakers.set(providerId, {
      state: 'CLOSED',
      failures: 0,
      openUntil: 0,
      probeInFlight: false,
    });
  }

  private checkRateLimit(feature: string, userId: string | undefined): void {
    if (!this.rateLimit || !userId) return;
    const key = `${feature}:${userId}`;
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.rateLimit.capacity, lastMs: now };
    const refill = ((now - b.lastMs) / 1000) * this.rateLimit.refillPerSec;
    b.tokens = Math.min(this.rateLimit.capacity, b.tokens + refill);
    b.lastMs = now;
    if (b.tokens < 1) {
      this.buckets.set(key, b);
      throw new RateLimitError(key);
    }
    b.tokens -= 1;
    this.buckets.set(key, b);
  }

  private degraded(feature: string): GenerateResult {
    const text =
      DEGRADED_OUTPUTS[feature as FeatureName] ?? 'fallback unavailable for feature';
    return {
      text,
      provider: 'degraded',
      costPaisa: 0,
      cached: false,
      degraded: true,
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }

  async generateReorder(
    orders: { orderId: string; status: string; placedAt: string; items: { productId: string; inStock?: boolean }[]; totalPaisa: number }[],
    opts: { now: string; typicalHours?: number[] },
  ): Promise<{ orderId: string; reason: string }> {
    // Build the prompt for the LLM
    const now = opts.now ?? new Date().toISOString();
    const typicalHours = (opts.typicalHours ?? [7, 18]) as number[];
    const orderSummaries = orders
      .slice(0, 10) // last 10 orders
      .map((o) => {
        const itemsStr = o.items.map((i) => `${i.productId}:${i.inStock !== false ? 'inStock' : 'out'}`).join(', ');
        return `- Order ${o.orderId}: status=${o.status}, placedAt=${o.placedAt}, items=[${itemsStr}], totalPaisa=${o.totalPaisa}`;
      })
      .join('\n');

    const prompt = `System: You are a reorder assistant for a grocery delivery app.
Select the best previous order to reorder based on:
1. Most recent successful order (preferred)
2. Order with the most items currently in stock
3. Order matching the user's typical purchase time (morning/evening)

Return exactly: { orderId, reason }

Current time: ${now}
User's last 10 orders:
${orderSummaries}
`;

    try {
      const result = await this.generate({
        feature: 'reorder',
        messages: [{ role: 'user', content: prompt }],
      });

      // Parse the LLM response: expect { orderId, reason }
      const text = result.text.trim();
      // Extract orderId and reason from the response
      const match = text.match(/{{\s*orderId\s*:\s*['"]([^'"]+)['"]\s*,\s*reason\s*:\s*['"]([^'"]+)['"]\s*}/);
      if (match && match[1] && match[2]) {
        return { orderId: match[1], reason: match[2] };
      }

      // Try simpler parsing - look for orderId and reason in the text
      const idMatch = text.match(/"orderId"\s*:\s*"([^"]+)"/);
      const reasonMatch = text.match(/"reason"\s*:\s*"([^"]+)"/);
      if (idMatch && reasonMatch && reasonMatch[1] && idMatch[1]) {
        return { orderId: idMatch[1], reason: reasonMatch[1] };
      }

      // If we can't parse, fall through to deterministic
      throw new Error('unparseable reorder response');
    } catch {
      // LLM unavailable → deterministic fallback
      const pick = pickReorderOrder(orders, opts);
      return { orderId: pick.orderId, reason: pick.reason };
    }
  }

  private async readCache(key: string): Promise<GenerateResult | null> {
    if (!this.cacheKv) return null;
    const hit = await this.cacheKv.get(key).catch(() => null);
    if (hit === null) return null;
    try {
      return JSON.parse(hit) as GenerateResult;
    } catch {
      return null; // corrupt entry (schema drift) → treat as miss, fail open
    }
  }

  async generate(input: GenerateInput): Promise<GenerateResult> {
    const started = Date.now();
    const provider = this.providerFor(input.feature);
    const key = input.cacheKey ?? AiGateway.normalizeCacheKey(input.feature, input.messages);
    const cached = await this.readCache(key);
    if (cached !== null) {
      this.onCall?.({
        feature: input.feature,
        provider: provider.id,
        tokens: cached.usage.inputTokens + cached.usage.outputTokens,
        latencyMs: Date.now() - started,
        cached: true,
        degraded: false,
        costPaisa: cached.costPaisa,
      });
      return { ...cached, cached: true };
    }
    this.checkRateLimit(input.feature, input.user?.id);
    if (!this.allowCall(provider.id)) {
      this.onCall?.({
        feature: input.feature,
        provider: provider.id,
        tokens: 0,
        latencyMs: Date.now() - started,
        cached: false,
        degraded: true,
        costPaisa: 0,
      });
      return this.degraded(input.feature);
    }
    const timeoutMs = input.timeoutMs ?? this.defaultTimeoutMs;
    let out: ProviderComplete;
    const probe = provider.complete(input.messages);
    try {
      out = await this.withTimeout(probe, timeoutMs);
      this.recordSuccess(provider.id);
    } catch {
      this.recordFailure(provider.id);
      // late accounting: a timed-out provider that still settles must still
      // count its cost (observability; budget enforcement stays on the fast path)
      void probe.then(
        (late) => this.accountLate(input.feature, provider.id, late),
        () => undefined,
      );
      const late = await this.readCache(key);
      if (late !== null) {
        this.onCall?.({
          feature: input.feature,
          provider: provider.id,
          tokens: late.usage.inputTokens + late.usage.outputTokens,
          latencyMs: Date.now() - started,
          cached: true,
          degraded: false,
          costPaisa: late.costPaisa,
        });
        return { ...late, cached: true };
      }
      this.onCall?.({
        feature: input.feature,
        provider: provider.id,
        tokens: 0,
        latencyMs: Date.now() - started,
        cached: false,
        degraded: true,
        costPaisa: 0,
      });
      return this.degraded(input.feature);
    }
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
      degraded: false,
      usage: out.usage,
    };
    if (this.cacheKv) {
      await this.cacheKv.set(key, JSON.stringify(result), this.cacheTtlSeconds).catch(() => undefined);
    }
    this.onCall?.({
      feature: input.feature,
      provider: provider.id,
      tokens: out.usage.inputTokens + out.usage.outputTokens,
      latencyMs: Date.now() - started,
      cached: false,
      degraded: false,
      costPaisa,
    });
    return result;
  }

  /** Counts a timed-out provider's eventual completion toward spend + logs it. */
  private accountLate(feature: string, providerId: string, out: ProviderComplete): void {
    const costPaisa = Math.max(
      1,
      Math.round((out.usage.inputTokens + out.usage.outputTokens) * TOKEN_COST_PAISA),
    );
    this.spendPaisa.set(feature, (this.spendPaisa.get(feature) ?? 0) + costPaisa);
    this.onCall?.({
      feature,
      provider: providerId,
      tokens: out.usage.inputTokens + out.usage.outputTokens,
      latencyMs: -1,
      cached: false,
      degraded: false,
      costPaisa,
    });
  }

  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`ai gateway timeout after ${ms}ms`)), ms);
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }

  spend(feature: string): number {
    return this.spendPaisa.get(feature) ?? 0;
  }
}

export { MockProvider, OllamaProvider, OpenAiCompatibleProvider } from './providers.js';
export { DEGRADED_OUTPUTS } from './degraded.js';
export type { FeatureName } from './degraded.js';
export { runAssistantGraph, sanitizeInput, STAGES, PIPELINE_BUDGET_MS } from './assistant-graph.js';
export type { GraphDeps, GraphResult, GraphProduct, GraphLineItem, StageName } from './assistant-graph.js';
export { createConsumerAgent, resolveTier, validateParams, TOOL_SCHEMAS } from './consumer-tools.js';
export type { AgentTier, ToolName, AgentImpls, AgentCallResult, AuditEntry, ConsumerAgent } from './consumer-tools.js';
export { scoreSite, SITE_TIERS } from './site-selection.js';
export type { SiteSignals, SiteScore } from './site-selection.js';
export { createMcpSession, handleJsonRpc, MCP_VERSION } from './mcp-rpc.js';
export type { McpRequest, McpResponse, McpSession } from './mcp-rpc.js';
export { handleMcpHttp, memMcpSessions } from './mcp-http.js';
export type { McpHttpDeps, McpHttpInput, McpHttpOutput } from './mcp-http.js';
export { buildAgentCard, handleA2a, memA2aTasks, A2A_VERSION } from './a2a.js';
export type { A2aAgentCard, A2aDeps, A2aTask, A2aTaskStore } from './a2a.js';
export { createSocialMonitor, draftReply, SUBS_PER_DAY_CAP } from './social-listen.js';
export type { Mention, DraftReply, MentionOutcome, MonitorState, SocialMonitor } from './social-listen.js';
export {
  runExperimentPipeline,
  assignVariant,
  significanceTest,
  VARIANT_BUCKETS,
  MIN_CONFIDENCE,
  MAX_REGEN,
  MAX_DEPLOY_RETRIES,
  SIGNIFICANCE_Z,
} from './experiment-pipeline.js';
export type { Signal, Hypothesis, Variant, PipelineAgents, PipelineInput, PipelineOutput, PipelineStage } from './experiment-pipeline.js';
export { evaluateExperiment, MAX_EXTENSIONS } from './experiment-pipeline.js';
export type { MonitorInput, MonitorOutput } from './experiment-pipeline.js';
