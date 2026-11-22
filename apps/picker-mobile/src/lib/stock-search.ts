import type { StoreProduct } from '@faltu/api-client';

type StockSearchFields = Pick<
  StoreProduct,
  'id' | 'name' | 'category' | 'brand' | 'barcode' | 'packSize' | 'variantLabel' | 'location'
>;

/** Search only product metadata actually supplied by the catalogue. */
export function matchesStockProductSearch(product: StockSearchFields, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;

  const searchable = [
    product.name,
    product.id,
    product.category,
    product.brand,
    product.barcode,
    product.packSize,
    product.variantLabel,
    product.location,
  ];

  return searchable.some((value) => String(value ?? '').toLowerCase().includes(normalizedQuery));
}
