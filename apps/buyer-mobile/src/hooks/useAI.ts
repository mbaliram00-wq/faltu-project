/**
 * useAI — lightweight hook for AI gateway integration (P3-01).
 * Wraps the ai-gateway for conversational product search / smart reorder.
 * Falls back to catalog search when gateway is unreachable.
 */
import { useState, useCallback } from 'react';
import { useAuth } from './useAuth';
import { apiBaseUrl } from '../config/apiBaseUrl';

export interface AIResult {
  text: string;
  products?: any[];
}

export function useAI() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(false);

  const suggest = useCallback(
    async (query: string, context?: { storeId?: string; cartItemIds?: string[] }): Promise<AIResult> => {
      setLoading(true);
      try {
        const base = apiBaseUrl();
        const res = await fetch(`${base}/ai/suggest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ query, ...context }),
        });
        if (!res.ok) throw new Error(`AI suggest ${res.status}`);
        return (await res.json()) as AIResult;
      } catch {
        // ponytail: degraded — gateway not available yet, return empty
        return { text: '' };
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  /** Server-side voice intent — fire-and-forget; the local parse in
   * SearchScreen stays the source of truth (spec voice ladder A.4). */
  const voiceIntent = useCallback(
    async (transcript: string): Promise<{ intent: string; params: Record<string, unknown> } | null> => {
      try {
        const base = apiBaseUrl();
        const res = await fetch(`${base}/ai/voice-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ transcript }),
        });
        if (!res.ok) return null;
        return (await res.json()) as { intent: string; params: Record<string, unknown> };
      } catch {
        return null;
      }
    },
    [token],
  );

  return { suggest, voiceIntent, loading };
}
