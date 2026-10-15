export class MockProvider {
    id;
    respond;
    tokensPerCall;
    constructor(id, respond = (m) => `mock:${m.map((x) => x.role).join('>')}`, tokensPerCall = 10) {
        this.id = id;
        this.respond = respond;
        this.tokensPerCall = tokensPerCall;
    }
    async complete(messages) {
        return {
            text: this.respond(messages),
            usage: { inputTokens: messages.length, outputTokens: this.tokensPerCall },
        };
    }
}
export class OllamaProvider {
    id;
    baseUrl;
    model;
    http;
    constructor(id, baseUrl = process.env.OLLAMA_URL ?? 'http://localhost:11434', model = process.env.OLLAMA_MODEL ?? 'qwen3:8b', http = fetch) {
        this.id = id;
        this.baseUrl = baseUrl;
        this.model = model;
        this.http = http;
    }
    async complete(messages) {
        const res = await this.http(`${this.baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ model: this.model, messages, stream: false }),
        });
        if (!res.ok) {
            throw new Error(`Ollama ${res.status}: ${await res.text().catch(() => '')}`);
        }
        const data = (await res.json());
        return {
            text: data.message?.content ?? '',
            usage: {
                inputTokens: data.prompt_eval_count ?? 0,
                outputTokens: data.eval_count ?? 0,
            },
        };
    }
}
/**
 * OpenAI-compatible chat-completions provider (no SDK — plain fetch against
 * `${baseUrl}/chat/completions`). `baseUrl` defaults to the OpenAI API v1 root;
 * point it at Azure/Groq/Together/vLLM to reuse the same adapter.
 */
export class OpenAiCompatibleProvider {
    id;
    baseUrl;
    model;
    apiKey;
    http;
    constructor(id, apiKey = process.env.OPENAI_API_KEY ?? '', baseUrl = process.env.OPENAI_API_BASE ?? 'https://api.openai.com/v1', model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini', http = fetch) {
        this.id = id;
        this.apiKey = apiKey;
        this.baseUrl = baseUrl;
        this.model = model;
        this.http = http;
    }
    async complete(messages) {
        const res = await this.http(`${this.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({ model: this.model, messages, stream: false }),
        });
        if (!res.ok) {
            throw new Error(`OpenAI-compatible ${res.status}: ${await res.text().catch(() => '')}`);
        }
        const data = (await res.json());
        return {
            text: data.choices?.[0]?.message?.content ?? '',
            usage: {
                inputTokens: data.usage?.prompt_tokens ?? 0,
                outputTokens: data.usage?.completion_tokens ?? 0,
            },
        };
    }
}
//# sourceMappingURL=providers.js.map