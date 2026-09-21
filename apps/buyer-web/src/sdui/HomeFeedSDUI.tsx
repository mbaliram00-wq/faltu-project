import { useMemo } from 'react';
import { useStore } from '../state/store';
import { SDUIRenderer } from './Renderer';
import { homeFeedToSDUI } from './converter';
import type { HomeFeedPayload } from './converter';

/**
 * Renders the home feed as an SDUI layout.
 * Reads homeFeed from the shared store (synced by vanilla main.ts)
 * and converts it to SDUILayout for the recursive renderer.
 */
export function HomeFeedSDUI() {
  const homeFeed = useStore((s) => (s as Record<string, unknown>)['homeFeed'] as HomeFeedPayload | null ?? null);

  const layout = useMemo(() => homeFeedToSDUI(homeFeed), [homeFeed]);

  if (!layout) return null;

  return <SDUIRenderer layout={layout} />;
}
