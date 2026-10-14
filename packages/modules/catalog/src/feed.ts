import { prisma } from '@faltu/db';
import type { Store } from './types.js';
import type { CatalogServiceDeps, StoreCore } from './service.js';

export interface FeedStore {
  id: string;
  name: string;
  imageUrl: string | null;
  rating: number | null;
  ratingCount: number;
  cuisine: string | null;
  etaMinutes: number;
  priceLevel: number;
  tags: string[];
}

export interface HomeSection {
  id: string;
  type: 'trending' | 'fast_delivery' | 'top_rated' | 'popular' | 'recommended' | 'recently_ordered' | 'new' | 'offers';
  title: string;
  emoji: string;
  items: FeedStore[];
}

export interface FeedBanner {
  id: string;
  title: string;
  subtitle: string;
  gradient: string;
  cta: string;
  target: string;
}

export interface HomeFeed {
  sections: HomeSection[];
  banners: FeedBanner[];
  updatedAt: string;
}

function storeToFeed(s: StoreCore & Pick<Store, 'rating'>, etaMinutes: number): FeedStore {
  return {
    id: s.id,
    name: s.name,
    imageUrl: s.imageUrl ?? null,
    rating: s.rating?.average ?? null,
    ratingCount: s.rating?.count ?? 0,
    // ponytail: real cuisine once Store.cuisine exists; null = grocery (the
    // old `s.location` mapping was a lie the UI displayed as cuisine.
    cuisine: s.cuisine ?? null,
    // Real city-anchor ETA when the fulfillment hook is wired; 10 = Gurgaon
    // CityConfig slaMinutes fallback so the promise still matches checkout.
    etaMinutes,
    priceLevel: 2,
    tags: [],
  };
}

export async function getHomeFeed(
  deps: CatalogServiceDeps = {},
  opts: { lat?: number; lng?: number; mode?: string; userId?: string } = {},
): Promise<HomeFeed> {
  const stores = await prisma.store.findMany({
    select: { id: true, name: true, location: true, cuisine: true, imageUrl: true, createdAt: true, updatedAt: true },
    take: 50,
  });

  // Batch fetch all ratings (fixes N+1 sequential getStoreRating calls)
  const storeIds = stores.map((s) => s.id);
  const ratingResults = deps.getStoreRating
    ? await Promise.all(
        storeIds.map(async (id) => {
          try {
            const r = await deps.getStoreRating!(id);
            return { id, average: r?.average ?? null, count: r?.count ?? 0 };
          } catch {
            return { id, average: null, count: 0 };
          }
        }),
      )
    : [];
  const ratingMap = new Map(ratingResults.map((r) => [r.id, r]));

  // Real per-store ETA from the city-anchor fulfillment hook; absent hook or
  // anchorless store falls back to the city SLA default below.
  const etaMap = new Map<string, number>();
  if (deps.getStoreFulfillment) {
    const etas = await Promise.all(
      storeIds.map(async (id) => {
        try {
          const f = await deps.getStoreFulfillment!(id);
          return { id, eta: f?.etaMinutes ?? null };
        } catch {
          return { id, eta: null };
        }
      }),
    );
    for (const e of etas) if (e.eta != null) etaMap.set(e.id, e.eta);
  }

  const feedStores: FeedStore[] = stores.map((s) => {
    const base: StoreCore = {
      id: s.id,
      name: s.name,
      location: s.location,
      cuisine: s.cuisine,
      imageUrl: s.imageUrl,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
    const r = ratingMap.get(s.id);
    return storeToFeed(
      { ...base, rating: r ? { average: r.average ?? 0, count: r.count } : null },
      etaMap.get(s.id) ?? 10,
    );
  });

  // Time-based personalised section
  const hour = new Date().getHours();
  let timeSection: HomeSection | null = null;
  if (hour >= 11 && hour < 14) {
    timeSection = {
      id: 'lunch', type: 'recommended', title: 'Quick lunch near you',
      emoji: '\u{1F371}', items: feedStores.filter((s) => s.etaMinutes <= 25).slice(0, 6),
    };
  } else if (hour >= 18 && hour < 21) {
    timeSection = {
      id: 'dinner', type: 'recommended', title: 'Dinner favourites',
      emoji: '\u{1F37D}\uFE0F', items: feedStores.filter((s) => (s.rating ?? 0) >= 4.0).slice(0, 6),
    };
  } else if (hour >= 7 && hour < 10) {
    timeSection = {
      id: 'breakfast', type: 'recommended', title: 'Start your day right',
      emoji: '\u2615', items: feedStores.slice(0, 6),
    };
  }

  // User history sections (if userId provided)
  let recentSection: HomeSection | null = null;
  let reorderSection: HomeSection | null = null;
  if (opts.userId) {
    try {
      const recentOrders = await prisma.order.findMany({
        where: { buyerId: opts.userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { storeId: true },
      });
      const recentStoreIds = [...new Set(recentOrders.map((o) => o.storeId).filter(Boolean))] as string[];
      if (recentStoreIds.length > 0) {
        const recentStores = feedStores.filter((s) => recentStoreIds.includes(s.id));
        recentSection = {
          id: 'recently_ordered', type: 'recently_ordered', title: 'Recently ordered',
          emoji: '\u{1F504}', items: recentStores.slice(0, 6),
        };
        reorderSection = {
          id: 'reorder', type: 'recommended', title: 'Order again',
          emoji: '\u{1F501}', items: recentStores.slice(0, 6),
        };
      }
    } catch { /* user history unavailable — continue without */ }
  }

  const trending = [...feedStores]
    .filter((s) => s.ratingCount >= 10)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 6);

  const topRated = [...feedStores]
    .filter((s) => (s.rating ?? 0) >= 4.5)
    .slice(0, 6);

  const fastDelivery = [...feedStores]
    .filter((s) => s.etaMinutes <= 20)
    .sort((a, b) => a.etaMinutes - b.etaMinutes)
    .slice(0, 6);

  const popular = [...feedStores]
    .sort((a, b) => b.ratingCount - a.ratingCount)
    .slice(0, 6);

  const offers = feedStores
    .filter((s) => s.tags.some((t) => t.toLowerCase().includes('offer') || t.toLowerCase().includes('discount')))
    .slice(0, 6);

  const sections: HomeSection[] = [
    ...(timeSection ? [timeSection] : []),
    ...(recentSection ? [recentSection] : []),
    { id: 'trending', type: 'trending', title: 'Trending near you', emoji: '\u{1F525}', items: trending },
    { id: 'fast_delivery', type: 'fast_delivery', title: 'Fast delivery', emoji: '\u26A1', items: fastDelivery },
    { id: 'top_rated', type: 'top_rated', title: 'Top rated', emoji: '\u2B50', items: topRated },
    ...(reorderSection ? [reorderSection] : []),
    ...(offers.length > 0
      ? [{ id: 'offers', type: 'offers' as const, title: 'Best offers', emoji: '\u{1F3F7}\uFE0F', items: offers }]
      : []),
    { id: 'popular', type: 'popular', title: 'Popular on Faltu', emoji: '\u{1F3C6}', items: popular },
  ];

  return {
    sections: sections.filter((s) => s.items.length > 0),
    banners: [],
    updatedAt: new Date().toISOString(),
  };
}
