/**
 * Qwen2 embeddings via Ollama for hybrid search. Silent null on any failure —
 * the hybrid path must degrade to BM25-only, never throw. Reads process.env
 * directly (catalog stays free of @faltu/utils bootstrap, like typesense.ts).
 */

const EMBEDDING_MODEL = 'qwen2';

/** Cheap env gate — no network. Hybrid path skips entirely when false. */
export function embeddingConfigured(): boolean {
  return !!process.env['OLLAMA_URL']?.trim() && process.env['LLM_ENABLED'] === '1';
}

export async function embedText(text: string): Promise<number[] | null> {
  const raw = process.env['OLLAMA_URL']?.trim();
  if (!raw || process.env['LLM_ENABLED'] !== '1' || !text.trim()) return null;
  try {
    const res = await fetch(`${raw.replace(/\/$/, '')}/api/embeddings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: EMBEDDING_MODEL, prompt: text }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: unknown };
    // Ollama returns number[]; guard shape so a schema drift degrades, not throws
    if (!Array.isArray(data.embedding) || !data.embedding.every((n) => typeof n === 'number')) {
      return null;
    }
    return data.embedding as number[];
  } catch {
    return null;
  }
}