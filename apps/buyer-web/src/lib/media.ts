const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export function imgSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE + url;
}

export function storeRating(store: {
  rating?: number | { average?: number; count?: number } | null;
}): number | null {
  const r = store.rating;
  if (r == null) return null;
  if (typeof r === 'number') return r > 0 ? r : null;
  if (typeof r.average === 'number' && (r.count ?? 0) > 0) return r.average;
  return null;
}

export function storeCuisine(store: { cuisine?: string | string[] | null }): string {
  const c = store.cuisine;
  if (!c) return '';
  return Array.isArray(c) ? c.join(', ') : String(c);
}
