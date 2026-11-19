import { perUnitPrice } from '@faltu/buyer-app';
import { imgSrc } from '../../lib/media';
import { AddToCartButton } from './AddToCartButton';
import { Badge } from './Badge';
import { useStore } from '../../state/store';

export interface ProductCardProduct {
  id: string;
  name: string;
  imageUrl?: string | null;
  pricePaisa: number;
  savingsPaisa?: number | null;
  rating?: number | null;
  ratingCount?: number;
  etaMinutes?: number;
  weight?: string;
  brand?: string;
  veg?: boolean | string | null;
  isVeg?: boolean;
  available?: number | null;
  storeId?: string;
}

export function ProductCard({ product, storeId, orderable = true, orderabilityLabel }: { product: ProductCardProduct; storeId?: string; orderable?: boolean; orderabilityLabel?: string }) {
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const open = useStore((s) => s.openProductDetail);
  const sponsoredIds = useStore((s) => (s as { sponsoredIds?: string[] }).sponsoredIds ?? []);
  const isSponsored = sponsoredIds.includes(product.id);
  const src = imgSrc(product.imageUrl);
  const original = product.savingsPaisa && product.savingsPaisa > 0
    ? product.pricePaisa + product.savingsPaisa
    : null;
  const veg = product.isVeg === true || product.veg === true || product.veg === 'true';
  const oos = product.available != null && product.available <= 0;
  const unit = perUnitPrice(product.pricePaisa, product.weight || product.name);

  return (
    <article className="card product-card-grid card-interactive">
      <button
        type="button"
        className="product-card-grid__media"
        onClick={() => open?.(product.id)}
        aria-label={product.name}
      >
        {src ? (
          <img src={src} alt="" width={160} height={160} loading="lazy" />
        ) : (
          <span className="product-thumb product-thumb--placeholder">{product.name[0]}</span>
        )}
      </button>
      <div className="product-card-grid__body">
        <div className="product-name">
          {veg && <span className="veg-badge" title="Vegetarian" aria-label="Vegetarian" />}
          {product.name}
          {isSponsored && <span className="badge-sponsored" title="Sponsored placement" aria-label="Sponsored">Sponsored</span>}
        </div>
        {(product.weight || product.brand) && (
          <div className="muted">{[product.weight, product.brand].filter(Boolean).join(' · ')}</div>
        )}
        <div className="product-meta">
          {original != null && <span className="product-price-original">{fmtPaisa(original)}</span>}
          <span className="product-price">{fmtPaisa(product.pricePaisa)}</span>
          {unit && <span className="product-unit-price">{unit.label}</span>}
          {product.savingsPaisa && product.savingsPaisa > 0 && (
            <span className="product-savings-badge">{fmtPaisa(product.savingsPaisa)} off</span>
          )}
        </div>
        {product.rating != null && (
          <Badge variant="success">★ {Number(product.rating).toFixed(1)}</Badge>
        )}
        {oos ? (
          <span className="muted">Out of stock</span>
        ) : (
          <AddToCartButton productId={product.id} storeId={storeId} canAdd={orderable} orderabilityLabel={orderabilityLabel} />
        )}
        {!orderable && orderabilityLabel && !oos && (
          <span className="muted" role="status" aria-live="polite">{orderabilityLabel}</span>
        )}
      </div>
    </article>
  );
}
