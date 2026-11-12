/** Stage 3 lite city config — subset of MULTI_CITY_CONFIG.md */

import type { PeakBand } from '@faltu/types';

/**
 * One surge peak window for the city (shared contract with dispatch via
 * @faltu/types; endHour exclusive, ≤ startHour wraps midnight).
 */
export type CityPeakBand = PeakBand;

export interface CityConfig {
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
  /**
   * Per-city surge peak windows (local wall clock). Missing → dispatch
   * DEFAULT_PEAK_BANDS apply.
   */
  peakBands?: CityPeakBand[];
}

/** Stage 7 lite serviceability hit for one city. */
export interface ServiceabilityHit {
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
  /** null = grocery/quick-commerce (no cuisine); string = restaurant cuisine. */
  cuisine?: string | null;
}

export interface ServiceabilityResult {
  lat: number;
  lng: number;
  /** Store = per-outlet coordinates; city = legacy city-anchor fallback. */
  scope: 'store' | 'city';
  serviceable: boolean;
  /** Nearest serviceable hit (or null). */
  best: ServiceabilityHit | null;
  hits: ServiceabilityHit[];
}

/** Stage 5 lite feature flag — subset of FEATURE_FLAGS.md */
export interface FeatureFlag {
  key: string;
  description: string;
  /** Effective on/off after killSwitch (and rollout/targeting at eval time). */
  enabled: boolean;
  /** True = force-disable regardless of enabled overlay. */
  killSwitch: boolean;
  /** 0–100 staged rollout; 100 = everyone. Evaluated per-user via consistent hash. */
  rolloutPercentage?: number;
  /** Explicit user allowlist (bypasses rollout). */
  userIds?: string[];
  /** Cohort allowlist (bypasses rollout when any cohort matches). */
  cohorts?: string[];
  /** Device-type allowlist (bypasses rollout when ctx.device matches). */
  devices?: string[];
  /** Geo-area allowlist (bypasses rollout when ctx.geo is inside any area). */
  geoAreas?: GeoArea[];
  /** Auto-enable after this instant (ISO). */
  afterDate?: string;
}

/** Circular area for geo-targeted flags: haversine radius in km. */
export interface GeoArea {
  lat: number;
  lng: number;
  radiusKm: number;
}

/** Per-user evaluation context for `isFlagEnabled` (rollout bucketing). */
export interface FlagEvalContext {
  userId?: string;
  cohorts?: string[];
  /** Device type (e.g. 'ios', 'android', 'web'). */
  device?: string;
  /** Buyer location for geo-targeted flags. */
  geo?: { lat: number; lng: number };
}

export interface CityConfigKv {
  get: (key: string) => Promise<string | null>;
  /** Optional write for Stage 5 admin flag PATCH. */
  set?: (key: string, value: string) => Promise<void>;
}

/** Same Redis surface as city overlay (shared kv). */
export type FeatureFlagKv = CityConfigKv;

export interface UpdateFlagInput {
  enabled?: boolean;
  killSwitch?: boolean;
  rolloutPercentage?: number;
  userIds?: string[];
  cohorts?: string[];
  devices?: string[];
  geoAreas?: GeoArea[];
  afterDate?: string;
}

/** Hot-updatable per-city parameters (whitelist; anchors/timezone stay code-bound). */
export interface UpdateCityInput {
  deliveryFeePaisa?: number;
  freeDeliveryAbovePaisa?: number;
  slaMinutes?: number;
  openLocal?: string;
  closeLocal?: string;
  radiusKm?: number;
  peakBands?: CityPeakBand[];
}

/** Stage 15–16 promo kinds. */
export type PromoKind = 'free_delivery' | 'fixed_discount' | 'percent_discount';

export interface PromoCode {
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
}

export interface UpdatePromoInput {
  enabled?: boolean;
  description?: string;
  discountPaisa?: number;
  discountPercent?: number;
  minSubtotalPaisa?: number;
  kind?: PromoKind;
}
