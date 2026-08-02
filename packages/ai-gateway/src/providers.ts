/**
 * Providers: Mock (tests/fallback) + Ollama (local, HTTP, no SDK deps).
 * OpenAI/Anthropic adapters slot into the same LlmProvider interface.
 */
import type { ChatMessage, LlmProvider, ProviderComplete } from './index.js';

export class MockProvider implements LlmProvider {
  readonly id: string;
  private readonly respond: (messages: ChatMessage[]) => string;
  private readonly tokensPerCall: number;

  constructor(
    id: string,
    respond: (messages: ChatMessage[]) => string = (m) =>
      `mock:${m.map((x) => x.role).join('>')}`,
    tokensPerCall = 10,
  ) {
    this.id = id;
    this.respond = respond;
    this.tokensPerCall = tokensPerCall;
  }

  async complete(messages: ChatMessage[]): Promise<ProviderComplete> {
    return {
      text: this.respond(messages),
      usage: { inputTokens: messages.length, outputTokens: this.tokensPerCall },
    };
  }
}

export class OllamaProvider implements LlmProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly http: typeof fetch;

  constructor(
    id: string,
    baseUrl = process.env.OLLAMA_URL ?? 'http://localhost:11434',
    model = process.env.OLLAMA_MODEL ?? 'qwen3:8b',
    http: typeof fetch = fetch,
  ) {
    this.id = id;
    this.baseUrl = baseUrl;
    this.model = model;
    this.http = http;
  }

  async complete(messages: ChatMessage[]): Promise<ProviderComplete> {
    const res = await this.http(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages, stream: false }),
    });
    if (!res.ok) {
      throw new Error(`Ollama ${res.status}: ${await res.text().catch(() => '')}`);
    }
    const data = (await res.json()) as {
      message?: { content?: string };
      eval_count?: number;
      prompt_eval_count?: number;
    };
    return {
      text: data.message?.content ?? '',
      usage: {
        inputTokens: data.prompt_eval_count ?? 0,
        outputTokens: data.eval_count ?? 0,
      },
    };
  }
}
