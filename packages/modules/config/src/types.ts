/** Stage 3 lite city config — subset of MULTI_CITY_CONFIG.md */

export type CityConfig = {
  slug: string;
  name: string;
  /** Store id for demo routing (optional). */
  defaultStoreId: string | null;
  deliveryFeePaisa: number;
  /** Free delivery above this order total (paisa); 0 = never free. */
  freeDeliveryAbovePaisa: number;
  slaMinutes: number;
  /** Operating hours local, 24h "HH:MM". */
  openLocal: string;
  closeLocal: string;
  currency: 'INR';
  timezone: string;
  /** Stage 7 lite — store/city anchor for serviceability (WGS84). */
  lat: number;
  lng: number;
  /** Delivery radius km from anchor. */
  radiusKm: number;
};

/** Stage 7 lite serviceability hit for one city. */
export type ServiceabilityHit = {
  citySlug: string;
  cityName: string;
  storeId: string | null;
  distanceKm: number;
  radiusKm: number;
  serviceable: boolean;
  /** Rough ETA when serviceable (city slaMinutes). */
  etaMinutes: number | null;
  openNow: boolean;
  openLocal: string;
  closeLocal: string;
};

export type ServiceabilityResult = {
  lat: number;
  lng: number;
  serviceable: boolean;
  /** Nearest serviceable hit (or null). */
  best: ServiceabilityHit | null;
  hits: ServiceabilityHit[];
};

/** Stage 5 lite feature flag — subset of FEATURE_FLAGS.md */
export type FeatureFlag = {
  key: string;
  description: string;
  /** Effective on/off after killSwitch. */
  enabled: boolean;
  /** True = force-disable regardless of enabled overlay. */
  killSwitch: boolean;
};

export type CityConfigKv = {
  get: (key: string) => Promise<string | null>;
  /** Optional write for Stage 5 admin flag PATCH. */
  set?: (key: string, value: string) => Promise<void>;
};

/** Same Redis surface as city overlay (shared kv). */
export type FeatureFlagKv = CityConfigKv;

export type UpdateFlagInput = {
  enabled?: boolean;
  killSwitch?: boolean;
};

/** Hot-updatable per-city parameters (whitelist; anchors/timezone stay code-bound). */
export type UpdateCityInput = {
  deliveryFeePaisa?: number;
  freeDeliveryAbovePaisa?: number;
  slaMinutes?: number;
  openLocal?: string;
  closeLocal?: string;
  radiusKm?: number;
};

/** Stage 15–16 promo kinds. */
export type PromoKind = 'free_delivery' | 'fixed_discount' | 'percent_discount';

export type PromoCode = {
  code: string;
  description: string;
  kind: PromoKind;
  /** For fixed_discount: max paisa off subtotal. */
  discountPaisa: number;
  /** Stage 16: for percent_discount (0–100). */
  discountPercent: number;
  /** Minimum cart subtotal (paisa) to apply. */
  minSubtotalPaisa: number;
  enabled: boolean;
};

export type UpdatePromoInput = {
  enabled?: boolean;
  description?: string;
  discountPaisa?: number;
  discountPercent?: number;
  minSubtotalPaisa?: number;
  kind?: PromoKind;
};
