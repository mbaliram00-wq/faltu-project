import type { StoreProduct } from '@faltu/api-client';

export interface MenuSection {
  key: string;
  title: string;
  data: StoreProduct[];
}

/**
 * Build menu sections from products and category facets.
 * Products without a matching category fall into an 'Uncategorized' bucket.
 * Sections are ordered by the facet order returned from the server;
 * any leftover products appear last.
 *
 * When a query string is provided, filter products locally.
 * If the product list was truncated at the server limit (200),
 * a footnote is returned indicating that search is needed for more.
 */
export function buildMenuSections(
  products: StoreProduct[],
  categories: { value: string; count: number }[],
  query?: string
): { sections: MenuSection[]; truncated: boolean; originalCount: number } {
  const originalCount = products.length;
  const queryLower = query?.toLowerCase().trim();

  let filteredProducts = products;
  let truncated = false;

  if (queryLower) {
    filteredProducts = products.filter((p) =>
      p.name.toLowerCase().includes(queryLower) ||
      (p.description?.toLowerCase().includes(queryLower) ?? false) ||
      (p.brand?.toLowerCase().includes(queryLower) ?? false)
    );
    // Server default limit is 200; if we hit it, flag for possible server search
    if (products.length >= 200 && filteredProducts.length < products.length) {
      truncated = true;
    }
  }

  // Group the (possibly filtered) products by category facet value
  const byCategory: Record<string, StoreProduct[]> = {};
  const uncategorized: StoreProduct[] = [];

  for (const p of filteredProducts) {
    const cat = p.category ?? '';
    const matching = categories.find((c) => c.value.toLowerCase() === cat.toLowerCase());
    if (matching) {
      if (!byCategory[matching.value]) byCategory[matching.value] = [];
      byCategory[matching.value].push(p);
    } else {
      uncategorized.push(p);
    }
  }

  // Sections in facet order, then uncategorized. Title counts what the list
  // actually renders — a facet total would contradict veg/query filtering.
  const sections: MenuSection[] = [];
  const seen = new Set<string>();

  for (const cat of categories) {
    if (seen.has(cat.value)) continue;
    seen.add(cat.value);
    const items = byCategory[cat.value] ?? [];
    if (items.length === 0) continue;
    sections.push({
      key: cat.value,
      title: `${cat.value} (${items.length})`,
      data: items,
    });
  }

  if (uncategorized.length > 0) {
    sections.push({
      key: 'uncategorized',
      title: 'Other',
      data: uncategorized,
    });
  }

  return {
    sections,
    truncated,
    originalCount,
  };
}

/** Simple local filter — keeps full section structure, returns only matching products. */
export function quickFilterProducts(
  products: StoreProduct[],
  query: string
): StoreProduct[] {
  const q = query.toLowerCase().trim();
  return products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.description?.toLowerCase().includes(q) ?? false) ||
      (p.brand?.toLowerCase().includes(q) ?? false)
  );
}