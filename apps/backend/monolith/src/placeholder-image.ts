import { createHash } from 'node:crypto';

export const CATEGORY_COLORS: Record<string, string> = {
  Dairy: '#f5e6c8',
  Beverages: '#cfe8f5',
};

export function categoryColor(category: string | null): string {
  const fallback = ['#e8e4f2', '#e4f2e8', '#f2e4e4', '#f2efe4'];
  if (!category) return fallback[0]!;
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return fallback[h % fallback.length]!;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function placeholderSvg(name: string, category: string | null): string {
  const color = CATEGORY_COLORS[category ?? ''] ?? categoryColor(category);
  const safe = escapeXml(name.slice(0, 40));
  const safeCategory = escapeXml(category ?? '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect width="400" height="300" fill="${color}"/>
  <text x="200" y="140" font-family="sans-serif" font-size="28" text-anchor="middle" fill="#333">${safe}</text>
  <text x="200" y="180" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#666">${safeCategory}</text>
</svg>`;
}

export function placeholderEtag(id: string, name: string, category: string | null): string {
  return `"${createHash('sha1').update(`${id}:${name}:${category ?? ''}`).digest('hex')}"`;
}