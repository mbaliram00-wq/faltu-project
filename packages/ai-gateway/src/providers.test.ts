import { describe, it, expect } from 'vitest';
import { OpenAiCompatibleProvider } from './providers.js';

describe('OpenAiCompatibleProvider', () => {
  it('posts chat-completions JSON with bearer auth and maps usage', async () => {
    let called: { url: string; init: RequestInit } | null = null;
    const http: typeof fetch = async (input, init) => {
      called = { url: String(input), init: init ?? {} };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'hello' } }],
          usage: { prompt_tokens: 12, completion_tokens: 3 },
        }),
        { status: 200 },
      );
    };
    const p = new OpenAiCompatibleProvider('openai', 'sk-test', 'https://api.example.com/v1', 'gpt-4o-mini', http);
    const res = await p.complete([{ role: 'user', content: 'hi' }]);
    expect(res.text).toBe('hello');
    expect(res.usage).toEqual({ inputTokens: 12, outputTokens: 3 });
    const c = called!;
    expect(c.url).toBe('https://api.example.com/v1/chat/completions');
    const body = JSON.parse(String(c.init.body)) as Record<string, unknown>;
    expect(body['model']).toBe('gpt-4o-mini');
    expect(body['stream']).toBe(false);
    const headers = c.init.headers as Record<string, string>;
    expect(headers['authorization']).toBe('Bearer sk-test');
  });

  it('throws with status on non-ok responses', async () => {
    const http: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 });
    const p = new OpenAiCompatibleProvider('openai', 'sk-wrong', 'https://api.example.com/v1', 'gpt-4o-mini', http);
    await expect(p.complete([{ role: 'user', content: 'hi' }])).rejects.toThrow(/401/);
  });

  it('defaults to empty text when choices are absent', async () => {
    const http: typeof fetch = async () => new Response(JSON.stringify({}), { status: 200 });
    const p = new OpenAiCompatibleProvider('openai', 'sk-test', 'https://api.example.com/v1', 'gpt-4o-mini', http);
    const res = await p.complete([{ role: 'user', content: 'hi' }]);
    expect(res.text).toBe('');
    expect(res.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });
});