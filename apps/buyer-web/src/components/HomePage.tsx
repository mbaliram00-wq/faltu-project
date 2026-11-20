import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../state/store';
import { PageContainer } from './ui/PageContainer';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { ProductCard, type ProductCardProduct } from './ui/ProductCard';
import { RestaurantCard, type RestaurantCardStore } from './ui/RestaurantCard';
import { FilterBar } from './ui/FilterBar';
import { imgSrc } from '../lib/media';
import { categoryIcon } from '../main';
import { useWebLocale } from './ui/LocaleProvider';
import { selectHomeRepeatOrder } from '../utils/homeRepeatOrder';

const HOME_PRODUCT_PREVIEW_COUNT = 12;

interface FeedSection {
  id: string;
  title: string;
  items: { id: string; name: string; imageUrl?: string | null; rating?: number | null; etaMinutes?: number }[];
}

export function HomePage() {
  const { t } = useWebLocale();
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const products = useStore((s) => s.products ?? []);
  const homeProducts = products.slice(0, HOME_PRODUCT_PREVIEW_COUNT);
  const stores = useStore((s) => s.stores ?? []);
  const categories = useStore((s) => s.categories ?? []);
  const homeFeed = useStore((s) => s.homeFeed as { sections?: FeedSection[] } | null);
  const orders = useStore((s) => s.recentOrders ?? []);
  const selectedStoreId = useStore((s) => s.selectedStoreId ?? '');
  const setCat = useStore((s) => s.setProductCategory);
  const reorder = useStore((s) => s.reorderOrder);
  const navigate = useNavigate();
  const repeatLabel = mode === 'grocery' ? t('home.buyAgain') : t('home.orderAgain');
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const token = useStore((s) => s.token);
  const devLogin = useStore((s) => s.devLogin);
  const statusMsg = useStore((s) => s.statusMsg ?? '');
  const hasCatalog = mode === 'restaurants' ? stores.length > 0 : products.length > 0;
  const offline = /connection|internet|lost/i.test(statusMsg);

  const repeatOrder = useMemo(() => selectHomeRepeatOrder(orders, stores, mode), [orders, stores, mode]);
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h >= 5 && h < 10) return { emoji: '🌅', text: t('home.goodMorning'), sub: t('home.breakfastSubtitle') };
    if (h < 14) return { emoji: '🍽️', text: t('home.lunchSpecials'), sub: t('home.lunchSubtitle') };
    if (h < 17) return { emoji: '☕', text: t('home.eveningSnacks'), sub: t('home.eveningSubtitle') };
    if (h < 21) return { emoji: '🌙', text: t('home.dinnerTime'), sub: t('home.dinnerSubtitle') };
    return { emoji: '🍔', text: t('home.lateNight'), sub: mode === 'grocery' ? t('home.lateNightStores') : t('home.lateNightRestaurants') };
  }, [mode, t]);
  const showHomeFilters = mode === 'restaurants' ? stores.length >= 8 : products.length >= 8;
  const feedSections = useMemo(() => {
    const seen = new Set<string>();
    const out: FeedSection[] = [];
    for (const section of homeFeed?.sections ?? []) {
      const ids = section.items.map((i) => i.id).join(',');
      if (!ids || seen.has(ids)) continue;
      seen.add(ids);
      out.push(section);
    }
    return out;
  }, [homeFeed]);

  if (bootLoading) {
    return (
      <PageContainer>
        <Skeleton height="48px" />
        <div className="product-grid" style={{ marginTop: '1rem' }}>
          <Skeleton height="180px" /><Skeleton height="180px" /><Skeleton height="180px" /><Skeleton height="180px" />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <main id="main">
        {hasCatalog && (
          <div className="time-banner">
            <span className="time-banner-emoji" aria-hidden="true">{greeting.emoji}</span>
            <div><div className="time-banner-text">{greeting.text}</div><div className="time-banner-sub">{greeting.sub}</div></div>
          </div>
        )}
        {repeatOrder && (
          <section className="card reorder-hero" aria-label={t('home.reorderAria')}>
            <div className="row-header">
              <div>
                <div className="muted">{t("home.yourUsual")}</div>
                <strong>{fmtPaisa(repeatOrder.totalPaisa ?? 0)}</strong>
                <span className="muted"> · {t("home.items").replace("{count}", String(repeatOrder.items?.length ?? 0))}</span>
              </div>
              <button type="button" className="primary" onClick={() => void reorder?.(String(repeatOrder.id))}>
                {repeatLabel}
              </button>
            </div>
          </section>
        )}

        {mode === 'grocery' && categories.length > 0 && (
          <section className="category-grid-section" aria-label={t("home.browseCategories")}>
            <h2 className="category-grid-title">{t("home.whatsOnMind")}</h2>
            <div className="category-grid" role="list">
              {categories.slice(0, 12).map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className="category-item"
                  role="listitem"
                  onClick={() => {
                    void setCat?.(c.value);
                    navigate(`/search?cat=${encodeURIComponent(c.value)}`);
                  }}
                >
                  <div
                    className="category-circle"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: categoryIcon(c.value) }}
                  />
                  <span className="category-label">{c.value}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {feedSections.map((section) => (
          <section key={section.id} className="discovery-rail" aria-label={section.title}>
            <h2 className="discovery-rail-title">{section.title}</h2>
            <div className="discovery-rail-track" role="list">
              {section.items.map((s) => {
                const meta = [
                  typeof s.rating === 'number' && Number.isFinite(s.rating) && s.rating > 0
                    ? `${s.rating.toFixed(1)} ★`
                    : null,
                  typeof s.etaMinutes === 'number' && Number.isFinite(s.etaMinutes) && s.etaMinutes > 0
                    ? t("home.minutes").replace("{minutes}", String(s.etaMinutes))
                    : null,
                ].filter((value): value is string => value !== null);
                return (
                  <Link key={s.id} to={`/store/${s.id}`} className="rail-card" role="listitem">
                    {imgSrc(s.imageUrl) ? <img src={imgSrc(s.imageUrl)!} alt="" width={48} height={48} loading="lazy" /> : null}
                    <span className="rail-card-name">{s.name}</span>
                    {meta.length > 0 && <span className="rail-card-meta">{meta.join(' · ')}</span>}
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        {hasCatalog && showHomeFilters && <FilterBar />}

        {mode === 'restaurants' ? (
          <section className="restaurant-grid" aria-label={t('search.restaurants')}>
            {stores.length > 0 && <h2 className="discovery-rail-title">{t("home.allRestaurants")}</h2>}
            {stores.length === 0 ? (
              <EmptyState
                title={offline ? t('home.cantReach') : token ? t('home.noRestaurants') : t('home.signInBrowse')}
                subtitle={offline ? statusMsg : token ? t('home.tryLocation') : t('home.noRestaurantsSignIn')}
                action={
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      if (!token && !offline) navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
                      else void devLogin?.();
                    }}
                  >
                    {offline || token ? t('home.retry') : t('nav.signIn')}
                  </button>
                }
              />
            ) : (
              <div className="restaurant-grid__track">
                {stores.map((s) => <RestaurantCard key={String(s.id)} store={s as RestaurantCardStore} />)}
              </div>
            )}
          </section>
        ) : (
          <section aria-label={t('search.products')}>
            {products.length > 0 && <h2 className="discovery-rail-title">{t("home.shop")}</h2>}
            {products.length === 0 ? (
              <EmptyState
                title={offline ? t('home.cantReach') : token ? t('home.nothingHere') : t('home.signInShop')}
                subtitle={offline ? statusMsg : token ? t('home.searchCategory') : t('home.catalogAfterSignIn')}
                action={
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      if (!token && !offline) navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
                      else void devLogin?.();
                    }}
                  >
                    {offline || token ? t('home.retry') : t('nav.signIn')}
                  </button>
                }
              />
            ) : (
              <>
                <div className="product-grid">
                  {homeProducts.map((p) => (
                    <ProductCard key={p.id} product={p as ProductCardProduct} storeId={selectedStoreId} />
                  ))}
                </div>
                {products.length > HOME_PRODUCT_PREVIEW_COUNT && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
                  <Link to="/search" className="filter-chip" aria-label={t('home.searchAllProducts')}>
                    {t('home.searchAllProducts')}
                  </Link>
                </div>
                )}
              </>
            )}
          </section>
        )}
      </main>
    </PageContainer>
  );
}
