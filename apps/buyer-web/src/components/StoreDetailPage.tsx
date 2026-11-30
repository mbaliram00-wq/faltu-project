import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useStore } from '../state/store';
import { Card } from './ui/Card';
import { Badge } from './ui/Badge';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { PageContainer } from './ui/PageContainer';
import { ProductCard, type ProductCardProduct } from './ui/ProductCard';
import { FilterBar } from './ui/FilterBar';
import { imgSrc, storeCuisine, storeRating, productsForStore } from '../lib/media';
import { useWebLocale } from './ui/LocaleProvider';

export function StoreDetailPage() {
  const { t: label } = useWebLocale();
  const { storeId } = useParams<{ storeId: string }>();
  const stores = useStore((s) => s.stores ?? []);
  const products = useStore((s) => s.products ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const category = useStore((s) => s.productCategory ?? '');
  const isRestaurant = useStore((s) => s.serviceMode === 'restaurants');
  const deliveryPinKey = useStore((s) => s.deliveryPinKey ?? 'no-pin');
  const detailDelivery = useStore((s) => s.storeDetailDelivery);
  const refreshDelivery = useStore((s) => s.refreshStoreDetailDelivery);
  const selectStore = useStore((s) => s.selectStore);
  const setCat = useStore((s) => s.setProductCategory);
  const cart = useStore((s) => s.cart);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const cartTotals = useStore((s) => s.cartTotals);
  const startCheckout = useStore((s) => s.startCheckout);
  const [menuQ, setMenuQ] = useState('');
  const [menuAttempt, setMenuAttempt] = useState(0);
  const [menuRead, setMenuRead] = useState<{ storeId: string; attempt: number; state: 'loading' | 'ready' | 'error' } | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    setMenuRead({ storeId, attempt: menuAttempt, state: 'loading' });
    if (!selectStore) {
      setMenuRead({ storeId, attempt: menuAttempt, state: 'error' });
      return;
    }
    void selectStore(storeId).then(
      () => { if (active) setMenuRead({ storeId, attempt: menuAttempt, state: 'ready' }); },
      () => { if (active) setMenuRead({ storeId, attempt: menuAttempt, state: 'error' }); },
    );
    return () => { active = false; };
  }, [storeId, selectStore, menuAttempt]);

  useEffect(() => { setMenuQ(''); }, [storeId]);
  useEffect(() => {
    if (isRestaurant && storeId) void refreshDelivery?.(storeId);
  }, [isRestaurant, storeId, deliveryPinKey, menuAttempt, refreshDelivery]);

  const store = stores.find((s) => String(s.id) === storeId);
  const menuState = menuRead?.storeId === storeId && menuRead?.attempt === menuAttempt ? menuRead?.state : 'loading';
  const delivery = detailDelivery?.storeId === storeId && detailDelivery?.pinKey === deliveryPinKey ? detailDelivery?.result : undefined;
  const deliveryState = delivery?.state ?? (deliveryPinKey === 'no-pin' ? 'unknown' : 'checking');
  const orderable = !isRestaurant || deliveryState === 'available';
  const deliveryLabel = delivery?.openNow === false ? label('store.closed')
    : deliveryState === 'available' ? label('search.deliveryAvailable')
    : deliveryState === 'unavailable' ? label('search.deliveryUnavailable')
    : deliveryState === 'checking' ? label('search.deliveryChecking')
    : deliveryPinKey === 'no-pin' ? label('search.deliverySetAddress') : label('search.deliveryUnknown');
  const scopedProducts = useMemo(() => productsForStore(products, storeId), [products, storeId]);
  const cats = useMemo(() => [...new Set(scopedProducts.map((p) => String(p.category ?? '')).filter(Boolean))], [scopedProducts]);
  const filtered = scopedProducts.filter((p) => {
    if (category && String((p as { category?: string }).category ?? '') !== category) return false;
    if (menuQ && !p.name.toLowerCase().includes(menuQ.trim().toLowerCase())) return false;
    return true;
  });

  if (bootLoading) {
    return <PageContainer><Skeleton height="200px" /><Skeleton /><Skeleton /></PageContainer>;
  }
  if (!store) {
    return <PageContainer><EmptyState title={label('store.notFound')} subtitle={label('store.outsideArea')} /></PageContainer>;
  }

  const rating = storeRating(store);
  const cuisine = storeCuisine(store);
  const src = imgSrc(typeof store.imageUrl === 'string' ? store.imageUrl : null);
  const totals = cartTotals?.();
  const cartCount = cart?.items?.reduce((n, i) => n + i.quantity, 0) ?? 0;
  // City-anchor fulfillment — null means "no promise", never an invented one.
  const etaMin = isRestaurant ? delivery?.etaMinutes ?? null : typeof store.etaMinutes === 'number' ? store.etaMinutes : null;
  const feePaisa = typeof store.deliveryFeePaisa === 'number' ? store.deliveryFeePaisa : null;
  const freeAbovePaisa = typeof store.freeDeliveryAbovePaisa === 'number' ? store.freeDeliveryAbovePaisa : null;
  const openNow = isRestaurant ? delivery?.openNow ?? null : typeof store.openNow === 'boolean' ? store.openNow : null;
  const hours =
    typeof store.openLocal === 'string' && typeof store.closeLocal === 'string'
      ? `${store.openLocal} – ${store.closeLocal}`
      : null;

  return (
    <PageContainer>
      <main id="main" className="store-layout">
        <div>
          <Card variant="elevated" style={{ marginBottom: '1rem' }}>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
              <div style={{ width: 80, height: 80, borderRadius: 'var(--radius-md)', background: 'var(--color-skeleton-base)', overflow: 'hidden', flexShrink: 0 }}>
                {src && <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </div>
              <div>
                <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{store.name}</h1>
                {cuisine && <div className="muted">{cuisine}</div>}
                <div style={{ display: 'flex', gap: '.5rem', marginTop: '.25rem', flexWrap: 'wrap' }}>
                  <Badge variant="success">★ {rating?.toFixed(1) ?? 'New'}</Badge>
                  {openNow != null && (
                    <Badge variant={openNow ? 'success' : 'warning'}>
                      {openNow ? label('store.openNow') : label('store.closed')}
                    </Badge>
                  )}
                  {etaMin != null && <Badge variant="neutral">{label(isRestaurant ? 'store.estimatedMinutes' : 'home.minutes').replace('{minutes}', String(etaMin))}</Badge>}
                  {feePaisa != null && (
                    <Badge variant="neutral">
                      {feePaisa === 0 ? label('store.freeDelivery') : `${fmtPaisa(feePaisa)} ${label('store.delivery')}`}
                    </Badge>
                  )}
                </div>
                {(freeAbovePaisa != null && freeAbovePaisa > 0 && feePaisa != null && feePaisa > 0) && (
                  <div className="muted" style={{ marginTop: '.25rem' }}>
                    {label('store.freeAbove').replace('{amount}', fmtPaisa(freeAbovePaisa))}
                  </div>
                )}
                {hours && <div className="muted" style={{ marginTop: '.25rem' }}>{label('store.hours').replace('{hours}', hours)}</div>}
              </div>
            </div>
          </Card>

          {isRestaurant && (
            <div role="status" aria-live="polite" style={{ marginBottom: '.75rem' }}>
              <p>{deliveryLabel}</p>
              {deliveryState !== 'available' && deliveryState !== 'checking' && deliveryPinKey !== 'no-pin' && (
                <button type="button" onClick={() => storeId && void refreshDelivery?.(storeId)}>{label('search.retryDeliveryCheck')}</button>
              )}
            </div>
          )}
          {menuState === 'ready' && cats.length > 0 && (
            <div className="menu-category-bar" role="navigation" aria-label={label('store.menuCategories')}>
              <button type="button" className={`category-chip${!category ? ' category-chip--active' : ''}`} aria-pressed={!category} onClick={() => void setCat?.('')}>{label('store.all')}</button>
              {cats.map((c) => (
                <button key={c} type="button" className={`category-chip${category === c ? ' category-chip--active' : ''}`} aria-pressed={category === c} onClick={() => void setCat?.(c)}>{c}</button>
              ))}
            </div>
          )}
          <FilterBar />

          <h2 style={{ fontSize: '1rem', margin: '1rem 0 .5rem' }}>{label('store.menu')}</h2>
          <input
            type="search"
            className="search-field__input"
            value={menuQ}
            onChange={(e) => setMenuQ(e.target.value)}
            placeholder={label('store.searchMenu')}
            aria-label={label('store.searchMenu')}
            style={{ marginBottom: '.75rem', maxWidth: 320 }}
          />
          {menuState === 'loading' ? (
            <div role="status" aria-live="polite"><p>{label('store.menuLoading')}</p><Skeleton /><Skeleton /></div>
          ) : menuState === 'error' ? (
            <div role="alert"><p>{label('store.menuFailed')}</p><button type="button" onClick={() => setMenuAttempt((n) => n + 1)}>{label('search.retryAction')}</button></div>
          ) : filtered.length === 0 ? (
            <EmptyState title={label("store.noItems")} subtitle={label("store.tryCategory")} />
          ) : (
            <div className="product-grid">
              {filtered.map((product) => (
                <ProductCard key={product.id} product={product as ProductCardProduct} storeId={storeId} orderable={orderable} orderabilityLabel={!orderable ? deliveryLabel : undefined} />
              ))}
            </div>
          )}
        </div>
        {cartCount > 0 && totals && (
          <aside className="store-cart-rail" aria-label={label('store.cartSummary')}>
            <div className="muted">{label('store.cartItems').replace('{count}', String(cartCount))}</div>
            <strong>{fmtPaisa(totals.totalPaisa)}</strong>
            <button type="button" className="primary" style={{ width: '100%', marginTop: '.5rem' }} onClick={() => startCheckout?.()}>
              Checkout
            </button>
          </aside>
        )}
      </main>
    </PageContainer>
  );
}
