import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { parseSearchIntent, intentSummary } from '@faltu/buyer-app';
import { useStore } from '../state/store';
import { PageContainer } from './ui/PageContainer';
import { ProductCard, type ProductCardProduct } from './ui/ProductCard';
import { RestaurantCard, type RestaurantCardStore } from './ui/RestaurantCard';
import { FilterBar } from './ui/FilterBar';
import { EmptyState } from './ui/EmptyState';
import { correctTypo } from '../lib/search';

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const cat = params.get('cat') ?? '';
  const sort = params.get('sort') ?? '';
  const vegParam = params.get('veg');
  const stockParam = params.get('stock');
  const products = useStore((s) => s.products ?? []);
  const stores = useStore((s) => s.stores ?? []);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const searchProducts = useStore((s) => s.searchProducts);
  const searchLoading = useStore((s) => s.searchLoading ?? false);
  const selectedStoreId = useStore((s) => s.selectedStoreId ?? '');
  const categories = useStore((s) => s.categories ?? []);
  const setCat = useStore((s) => s.setProductCategory);
  const setSort = useStore((s) => s.setProductSort);
  const setVeg = useStore((s) => s.setVegFilter);
  const setStock = useStore((s) => s.setInStockOnly);

  const intent = query.trim() ? parseSearchIntent(query) : null;
  const searchText = intent?.text || query;

  useEffect(() => {
    if (cat) void setCat?.(cat);
    if (sort) void setSort?.(sort);
    if (vegParam === '1') void setVeg?.(true);
    else if (vegParam === '0') void setVeg?.(false);
    if (stockParam === '1') void setStock?.(true);
  }, [cat, sort, vegParam, stockParam, setCat, setSort, setVeg, setStock]);

  useEffect(() => {
    const parsed = query.trim() ? parseSearchIntent(query) : null;
    if (parsed?.diets.includes('veg') && !parsed.diets.includes('non-veg')) void setVeg?.(true);
    else if (parsed?.diets.includes('non-veg')) void setVeg?.(false);
    const q = parsed?.text || query;
    if (q) void searchProducts?.(q);
  }, [query, searchProducts, setVeg]);

  const run = (q: string) => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q);
    else next.delete('q');
    setParams(next);
    void searchProducts?.(q);
  };

  const isRestaurants = mode === 'restaurants';
  const typo = query.trim() ? correctTypo(query) : null;
  const budget = intent?.budgetPaisa ?? null;
  const shownProducts = budget != null
    ? products.filter((p) => p.pricePaisa <= budget)
    : products;
  const empty = !searchLoading && (query || cat) && (isRestaurants ? stores.length === 0 : shownProducts.length === 0);

  return (
    <PageContainer>
      <main id="main" className="listing-layout">
        <FilterBar variant="sidebar" />
        <div>
          {intent && (intent.budgetPaisa || intent.diets.length || intent.mealTime) && (
            <p className="muted" style={{ marginTop: '.5rem' }}>{intentSummary(intent)}</p>
          )}
          {typo && (
            <p className="muted" style={{ marginTop: '.5rem' }}>
              Showing results for <button type="button" className="ghost" onClick={() => run(typo)}>{typo}</button>
            </p>
          )}
          <div className="filter-chips filter-chips--mobile">
            <FilterBar />
          </div>
          {searchLoading && (
            <div className="skeleton-rows" style={{ paddingTop: '1rem' }} aria-busy="true">
              <div className="skeleton-row" style={{ height: 80 }} />
              <div className="skeleton-row" style={{ height: 80 }} />
              <div className="skeleton-row" style={{ height: 80 }} />
            </div>
          )}
          {empty && (
            <EmptyState
              title={`Nothing matched “${query || cat}”`}
              subtitle="Try another term or browse a category"
              action={
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                  {categories.slice(0, 4).map((c) => (
                    <button key={c.value} type="button" className="filter-chip" onClick={() => run(c.value)}>{c.value}</button>
                  ))}
                  <Link to="/">Browse home</Link>
                </div>
              }
            />
          )}
          {isRestaurants ? (
            <div className="restaurant-grid__track" style={{ marginTop: '1rem' }}>
              {stores.map((store) => (
                <RestaurantCard key={String(store.id)} store={store as RestaurantCardStore} />
              ))}
            </div>
          ) : (
            <div className="product-grid" style={{ marginTop: '1rem' }}>
              {shownProducts.map((product) => (
                <ProductCard key={product.id} product={product as ProductCardProduct} storeId={selectedStoreId} />
              ))}
            </div>
          )}
        </div>
      </main>
    </PageContainer>
  );
}
