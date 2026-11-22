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
import { useWebLocale } from './ui/LocaleProvider';

export function SearchPage() {
  const { t } = useWebLocale();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const cat = params.get('cat') ?? '';
  const sort = params.get('sort') ?? '';
  const stockParam = params.get('stock');
  const products = useStore((s) => s.products ?? []);
  const searchStores = useStore((s) => s.searchStores ?? []);
  const searchDeliveryByStore = useStore((s) => s.searchDeliveryByStore ?? {});
  const searchDeliveryPinKey = useStore((s) => s.searchDeliveryPinKey ?? 'no-pin');
  const retrySearchDelivery = useStore((s) => s.retrySearchOutletAvailability);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const searchProducts = useStore((s) => s.searchProducts);
  const searchLoading = useStore((s) => s.searchLoading ?? false);
  const searchError = useStore((s) => s.searchError ?? null);
  const searchTotal = useStore((s) => s.searchTotal ?? 0);
  const searchHasMore = useStore((s) => s.searchHasMore ?? false);
  const searchLoadingMore = useStore((s) => s.searchLoadingMore ?? false);
  const searchLoadMoreError = useStore((s) => s.searchLoadMoreError ?? null);
  const loadMoreSearchProducts = useStore((s) => s.loadMoreSearchProducts);
  const categories = useStore((s) => s.categories ?? []);
  const storeCat = useStore((s) => s.productCategory ?? '');
  const storeSort = useStore((s) => s.productSort ?? 'name');
  const storeStock = useStore((s) => s.productInStockOnly ?? false);
  const setCat = useStore((s) => s.setProductCategory);
  const setSort = useStore((s) => s.setProductSort);
  const setStock = useStore((s) => s.setInStockOnly);

  const intent = query.trim() ? parseSearchIntent(query) : null;

  // URL params → store setters. Guard on divergence: FilterBar already calls
  // the setter directly, so an unguarded call here re-ran the fetch (double
  // request per chip click).
  useEffect(() => {
    if (cat && cat !== storeCat) void setCat?.(cat);
    if (sort && sort !== storeSort) void setSort?.(sort);
    if (stockParam === '1' && !storeStock) void setStock?.(true);
  }, [cat, sort, stockParam, storeCat, storeSort, storeStock, setCat, setSort, setStock]);

  // The query itself is the single fetch driver — run() and NavBar only
  // touch the URL, so each search fires exactly once.
  useEffect(() => {
    // Send the original query to main.ts so budget/meal intent is parsed once
    // and its constraints are included in the server request.
    void searchProducts?.(query);
  }, [query, searchProducts]);

  // URL is the source of truth; the effect above fetches. Calling
  // searchProducts here too fired two requests per submit.
  const run = (q: string) => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q);
    else next.delete('q');
    setParams(next);
  };

  const isRestaurants = mode === 'restaurants';
  const typo = query.trim() ? correctTypo(query) : null;
  const qMatch = (intent?.text || query).trim().toLowerCase();
  const shownStores = qMatch.length >= 2 ? searchStores : [];
  const hasDeliveryPin = searchDeliveryPinKey !== 'no-pin';
  const deliveryStateFor = (storeId: string) =>
    searchDeliveryByStore[storeId] ?? (hasDeliveryPin ? 'checking' : 'unknown');
  const deliveryLabelFor = (state: 'available' | 'unavailable' | 'unknown' | 'checking') => {
    switch (state) {
      case 'available': return t('search.deliveryAvailable');
      case 'unavailable': return t('search.deliveryUnavailable');
      case 'checking': return t('search.deliveryChecking');
      default: return hasDeliveryPin ? t('search.deliveryUnknown') : t('search.deliverySetAddress');
    }
  };
  const resultStoreIds = [...new Set([
    ...shownStores.map((store) => String(store.id)),
    ...products.map((product) => String((product as { storeId?: string }).storeId ?? '')),
  ].filter(Boolean))];
  const hasUnknownDeliveryEligibility = hasDeliveryPin && resultStoreIds.some((id) => deliveryStateFor(id) === 'unknown');
  const needsDeliveryAddress = !hasDeliveryPin && resultStoreIds.length > 0;
  const empty = !searchLoading && !searchError && (query || cat) && products.length === 0 && shownStores.length === 0;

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
              {t('search.showingFor')} <button type="button" className="ghost" onClick={() => run(typo)}>{typo}</button>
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
          {searchError && !searchLoading && (
            <EmptyState
              title={t('search.cantLoad')}
              subtitle={t('search.checkConnection')}
              action={
                <button type="button" className="filter-chip" onClick={() => void searchProducts?.(query)}>
                  {t('search.retryAction')}
                </button>
              }
            />
          )}
          {needsDeliveryAddress && (
            <p className="muted" role="status" style={{ marginTop: '.75rem' }}>
              <Link to="/addresses">{t('search.deliverySetAddress')}</Link>
            </p>
          )}
          {hasUnknownDeliveryEligibility && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => retrySearchDelivery?.()}
              disabled={!retrySearchDelivery}
              aria-label={t('search.retryDeliveryCheck')}
              style={{ marginTop: '.75rem', minHeight: '2.75rem' }}
            >
              {t('search.retryDeliveryCheck')}
            </button>
          )}
          {shownStores.length > 0 && (
            <section aria-label={isRestaurants ? t('search.restaurants') : t('search.stores')} style={{ marginTop: '1rem' }}>
              <h2 className="section-title">{isRestaurants ? t('search.restaurants') : t('search.stores')}</h2>
              <div className="restaurant-grid__track">
                {shownStores.map((store) => {
                  const deliveryState = deliveryStateFor(String(store.id));
                  return (
                    <RestaurantCard
                      key={String(store.id)}
                      store={store as RestaurantCardStore}
                      deliveryState={deliveryState}
                      deliveryLabel={deliveryLabelFor(deliveryState)}
                    />
                  );
                })}
              </div>
            </section>
          )}
          {products.length > 0 && (
            <>
              <h2 className="section-title" style={{ marginTop: '1rem' }}>
                {isRestaurants ? t('search.dishes') : t('search.products')}
              </h2>
              <div className="product-grid">
                {products.map((product) => {
                  const storeId = String((product as { storeId?: string }).storeId ?? '');
                  const deliveryState = deliveryStateFor(storeId);
                  return (
                    <ProductCard
                      key={product.id}
                      product={product as ProductCardProduct}
                      storeId={storeId || undefined}
                      orderable={deliveryState === 'available'}
                      orderabilityLabel={deliveryLabelFor(deliveryState)}
                    />
                  );
                })}
              </div>
              {searchTotal > 0 && (
                <p className="muted" role="status" aria-live="polite" style={{ marginTop: '.75rem' }}>
                  {t('search.showingCount')
                    .replace('{shown}', String(products.length))
                    .replace('{total}', String(searchTotal))}
                </p>
              )}
              {searchHasMore && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '.5rem', marginTop: '1rem' }}>
                  {searchLoadMoreError && <p className="muted" role="alert">{t('search.loadMoreFailed')}</p>}
                  <button
                    type="button"
                    className="filter-chip"
                    onClick={() => void loadMoreSearchProducts?.()}
                    disabled={searchLoadingMore || !loadMoreSearchProducts}
                    aria-busy={searchLoadingMore}
                    style={{ minHeight: '2.75rem', minWidth: '10rem' }}
                  >
                    {searchLoadingMore
                      ? t('search.loadingMore')
                      : searchLoadMoreError
                        ? t('search.retryLoadMore')
                        : t('search.loadMore')}
                  </button>
                </div>
              )}
            </>
          )}
          {empty && (
            <EmptyState
              title={t('search.nothingMatched').replace('{query}', query || cat)}
              subtitle={t('search.tryTerm')}
              action={
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                  {categories.slice(0, 4).map((c) => (
                    <button key={c.value} type="button" className="filter-chip" onClick={() => run(c.value)}>{c.value}</button>
                  ))}
                  <Link to="/">{t("search.browseHome")}</Link>
                </div>
              }
            />
          )}
          {!query && !cat && !searchLoading && (
            <p className="muted" style={{ marginTop: '1rem' }}>{t("search.typeToSearch")}</p>
          )}
        </div>
      </main>
    </PageContainer>
  );
}
