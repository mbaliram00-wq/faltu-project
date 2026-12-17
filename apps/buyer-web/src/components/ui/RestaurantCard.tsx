import { Link } from 'react-router-dom';
import { useWebLocale } from './LocaleProvider';
import { imgSrc, storeCuisine, storeRating, restaurantDeliveryEstimate } from '../../lib/media';

export interface RestaurantCardStore {
  id: string;
  name: string;
  imageUrl?: string | null;
  rating?: number | { average?: number; count?: number } | null;
  cuisine?: string | string[] | null;
  etaMinutes?: number | null;
  prepMinutes?: number;
  slaMinutes?: number;
  openNow?: boolean | null;
  offers?: { text?: string }[];
}

export function RestaurantCard({ store, deliveryState, deliveryLabel }: { store: RestaurantCardStore; deliveryState?: 'available' | 'unavailable' | 'unknown' | 'checking'; deliveryLabel?: string }) {
  const { t } = useWebLocale();
  const rating = storeRating(store);
  const cuisine = storeCuisine(store);
  const eta = restaurantDeliveryEstimate(store, deliveryState);
  const src = imgSrc(store.imageUrl);
  const closed = store.openNow === false;
  const offer = store.offers?.[0]?.text;

  return (
    <Link to={`/store/${store.id}`} className="restaurant-card" data-store-id={store.id}>
      {src ? (
        <img src={src} alt="" className="restaurant-card__image" loading="lazy" />
      ) : (
        <div className="restaurant-card__image" style={{ background: 'var(--color-skeleton-base)' }} />
      )}
      <div className="restaurant-card__scrim">
        {offer && <div className="restaurant-card__offer">{offer}</div>}
        <div className="restaurant-card__name">{store.name}</div>
        <div className="restaurant-card__meta">
          <span className={`rating-chip${rating != null && rating >= 4 ? ' rating-chip--high' : ''}`}>
            {rating != null ? `${rating.toFixed(1)} ★` : t('home.new')}
          </span>
          {eta != null && <span>{t('store.estimatedMinutes').replace('{minutes}', String(eta))}</span>}
        </div>
        {cuisine && <div className="restaurant-card__cuisine">{cuisine}</div>}
      </div>
      {closed && <div className="restaurant-card__closed">{t('store.closed')}</div>}
      {deliveryState && deliveryLabel && (
        <span
          className={'restaurant-card__delivery-state restaurant-card__delivery-state--' + deliveryState}
          role="status"
          aria-live="polite"
        >
          {deliveryLabel}
        </span>
      )}
    </Link>
  );
}
