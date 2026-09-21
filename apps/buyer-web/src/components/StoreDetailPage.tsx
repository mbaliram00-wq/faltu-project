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
import { imgSrc, storeCuisine, storeRating } from '../lib/media';

export function StoreDetailPage() {
  const { storeId } = useParams<{ storeId: string }>();
  const stores = useStore((s) => s.stores ?? []);
  const products = useStore((s) => s.products ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const selectedStoreId = useStore((s) => s.selectedStoreId ?? '');
  const category = useStore((s) => s.productCategory ?? '');
  const selectStore = useStore((s) => s.selectStore);
  const setCat = useStore((s) => s.setProductCategory);
  const cart = useStore((s) => s.cart);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const cartTotals = useStore((s) => s.cartTotals);
  const startCheckout = useStore((s) => s.startCheckout);
  const [menuQ, setMenuQ] = useState('');

  useEffect(() => {
    if (storeId && storeId !== selectedStoreId) void selectStore?.(storeId);
  }, [storeId, selectedStoreId, selectStore]);

  const store = stores.find((s) => String(s.id) === storeId);
  const cats = useMemo(() => [...new Set(products.map((p) => String((p as { category?: string }).category ?? '')).filter(Boolean))], [products]);
  const filtered = products.filter((p) => {
    if (category && String((p as { category?: string }).category ?? '') !== category) return false;
    if (menuQ && !p.name.toLowerCase().includes(menuQ.trim().toLowerCase())) return false;
    return true;
  });

  if (bootLoading) {
    return <PageContainer><Skeleton height="200px" /><Skeleton /><Skeleton /></PageContainer>;
  }
  if (!store) {
    return <PageContainer><EmptyState title="Store not found" subtitle="It may be outside your area" /></PageContainer>;
  }

  const rating = storeRating(store);
  const cuisine = storeCuisine(store);
  const src = imgSrc(typeof store.imageUrl === 'string' ? store.imageUrl : null);
  const totals = cartTotals?.();
  const cartCount = cart?.items?.reduce((n, i) => n + i.quantity, 0) ?? 0;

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
                <div style={{ display: 'flex', gap: '.5rem', marginTop: '.25rem' }}>
                  <Badge variant="success">★ {rating?.toFixed(1) ?? 'New'}</Badge>
                </div>
              </div>
            </div>
          </Card>

          {cats.length > 0 && (
            <div className="menu-category-bar" role="navigation" aria-label="Menu categories">
              <button type="button" className={`category-chip${!category ? ' category-chip--active' : ''}`} onClick={() => void setCat?.('')}>All</button>
              {cats.map((c) => (
                <button key={c} type="button" className={`category-chip${category === c ? ' category-chip--active' : ''}`} onClick={() => void setCat?.(c)}>{c}</button>
              ))}
            </div>
          )}
          <FilterBar />

          <h2 style={{ fontSize: '1rem', margin: '1rem 0 .5rem' }}>Menu</h2>
          <input
            type="search"
            className="search-field__input"
            value={menuQ}
            onChange={(e) => setMenuQ(e.target.value)}
            placeholder="Search menu…"
            aria-label="Search menu"
            style={{ marginBottom: '.75rem', maxWidth: 320 }}
          />
          {filtered.length === 0 ? (
            <EmptyState title="No items available" subtitle="Try another category" />
          ) : (
            <div className="product-grid">
              {filtered.map((product) => (
                <ProductCard key={product.id} product={product as ProductCardProduct} storeId={storeId} />
              ))}
            </div>
          )}
        </div>
        {cartCount > 0 && totals && (
          <aside className="store-cart-rail" aria-label="Cart summary">
            <div className="muted">{cartCount} items</div>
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
