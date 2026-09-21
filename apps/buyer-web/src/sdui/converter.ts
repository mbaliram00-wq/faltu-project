/**
 * Converts the existing HomeFeedPayload (from GET /feed/home)
 * into a full SDUILayout for the SDUI renderer.
 *
 * This is the bridge between the current backend API and the new
 * SDUI system. As the backend adopts SDUI natively, this converter
 * becomes unnecessary — the backend will send SDUILayout directly.
 */
import type { SDUILayout, SDUIBlock } from './schema';

interface FeedSection {
  id: string;
  type: string;
  title: string;
  emoji: string;
  items: Array<{
    id: string;
    name: string;
    imageUrl: string | null;
    rating: number | null;
    ratingCount: number;
    cuisine: string | null;
    etaMinutes: number;
    priceLevel: number;
    tags: string[];
  }>;
}

interface FeedBanner {
  id: string;
  title: string;
  subtitle: string;
  gradient: string;
  cta: string;
  target: string;
}

export interface HomeFeedPayload {
  sections: FeedSection[];
  banners: FeedBanner[];
  updatedAt: string;
}

export function homeFeedToSDUI(feed: HomeFeedPayload | null): SDUILayout | null {
  if (!feed) return null;

  const blocks: SDUIBlock[] = [];

  // Banners → banner blocks
  for (const banner of feed.banners) {
    blocks.push({
      id: `banner-${banner.id}`,
      type: 'banner',
      title: banner.title,
      subtitle: banner.subtitle,
      gradient: banner.gradient,
      cta: banner.cta,
      target: banner.target,
    });
  }

  // Sections → rail blocks
  for (const section of feed.sections) {
    if (!section.items?.length) continue;
    blocks.push({
      id: `rail-${section.id}`,
      type: 'rail',
      title: section.title,
      emoji: section.emoji,
      items: section.items,
    });
  }

  return {
    version: 1,
    blocks,
    updatedAt: feed.updatedAt,
  };
}
