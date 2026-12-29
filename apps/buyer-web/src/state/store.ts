/**
 * Shared state bridge between vanilla TS and React components.
 * Vanilla code writes via setState(); React reads via useStore().
 */
import { useSyncExternalStore } from 'react';
import type { OutletDelivery } from '../lib/outlet-delivery';

type Listener = () => void;

export type ServiceMode = 'grocery' | 'restaurants';
export type CheckoutStep = 'address' | 'offer' | 'payment' | 'confirm';
export type PaymentUiStatus = 'idle' | 'processing' | 'success' | 'failed';
export type SearchOutletDeliveryState = 'available' | 'unavailable' | 'unknown' | 'checking';

export interface CartTotals {
  subtotalPaisa: number;
  savingsPaisa: number;
  feePaisa: number;
  taxPaisa: number;
  totalPaisa: number;
  remaining: number;
  progress: number;
  freeAbove: number;
  /** false = no city config → fee unknown, UI must not claim "free". */
  feeKnown: boolean;
}

export interface CityChip {
  slug: string;
  name: string;
  slaMinutes?: number;
  deliveryFeePaisa?: number;
  freeDeliveryAbovePaisa?: number;
}

export interface AddressEntry {
  id: string;
  lat: number;
  lng: number;
  citySlug?: string | null;
  label?: string | null;
  street?: string;
  city?: string;
}

export interface AppState {
  cart: import('@faltu/api-client').Cart | null;
  cartStock: { ok: boolean; lines: { productId: string; quantity?: number; available?: number | null; ok?: boolean }[] } | null;
  products: import('@faltu/api-client').StoreProduct[];
  /** Product ids with a scored sponsored placement for the active store. */
  sponsoredIds?: string[];
  stores: import('@faltu/api-client').Store[];
  /** Store hits from the last cross-store search (q-scoped, cap 8). */
  searchStores: import('@faltu/api-client').Store[];
  /** Per-outlet serviceability for the selected delivery pin (discovery hint only). */
  searchDeliveryByStore?: Record<string, SearchOutletDeliveryState>;
  searchDeliveryPinKey?: string;
  /** Actual selected pin, independently of search result state. */
  deliveryPinKey?: string;
  storeDetailDelivery?: { storeId: string; pinKey: string; result: OutletDelivery };
  refreshStoreDetailDelivery?: (storeId: string) => Promise<void>;
  /** Recheck current search outlets for the selected pin without fetching the catalogue again. */
  retrySearchOutletAvailability?: () => void;
  recentOrders: import('@faltu/api-client').Order[];
  notifications: import('@faltu/api-client').Notification[];
  notifUnread: number;
  selectedStoreId: string;
  selectedCitySlug: string;
  cities: CityChip[];
  categories: { value: string; count: number }[];
  serviceMode: ServiceMode;
  bootLoading: boolean;
  searchLoading: boolean;
  /** Last search request failure; kept separate from a successful zero-result query. */
  searchError?: string | null;
  /** Exact backend total after current global-search filters. */
  searchTotal?: number;
  searchHasMore?: boolean;
  searchLoadingMore?: boolean;
  searchLoadMoreError?: string | null;
  statusMsg: string;
  token: string | null;
  checkoutStep: CheckoutStep | null;
  tipPaisa: number;
  promoCode: string;
  deliveryNote: string;
  deliveryNoteCode: string;
  homeFeed: unknown;
  addressBook: AddressEntry[];
  /** Last address-book read failure; null means the list is server-confirmed. */
  addressBookError?: string | null;
  addressBookLoading?: boolean;
  /** Retry the authoritative delivery-pin read without discarding last confirmed data. */
  refreshAddressBook?: () => Promise<void>;
  /** ID of the delivery pin currently synchronized into checkout's quote/order payload. */
  selectedCheckoutAddressId: string;
  addressSelectionBusy?: boolean;
  checkoutPaymentMethod: string;
  youpiUpiAvailable?: boolean;
  paymentMethodsChecking?: boolean;
  checkoutBusy?: boolean;
  refreshPaymentMethods?: () => Promise<void>;
  paymentStatus: PaymentUiStatus;
  orderTimeline: unknown;
  productQuery: string;
  productCategory: string;
  productSort: string;
  vegOnlyFilter: boolean | null;
  productInStockOnly: boolean;
  fmtPaisa: (paisa: number) => string;
  cartTotals: () => CartTotals;
  switchServiceMode?: () => void;
  setServiceMode?: (mode: ServiceMode) => Promise<void>;
  devLogin?: () => Promise<void>;
  applySession?: (token: string, refreshToken?: string) => Promise<void>;
  logout?: () => Promise<void>;
  addToCart?: (productId: string, storeId?: string) => Promise<void>;
  updateCartItemQty?: (productId: string, qty: number) => Promise<void>;
  removeCartItem?: (productId: string) => Promise<void>;
  clearCart?: () => Promise<void>;
  trimCartStock?: () => Promise<void>;
  startCheckout?: () => void;
  selectCheckoutAddress?: (id: string) => Promise<void>;
  nextCheckoutStep?: () => void;
  prevCheckoutStep?: () => void;
  setCheckoutPaymentMethod?: (method: string) => void;
  setPromoCode?: (code: string) => void;
  placeOrder?: () => Promise<void>;
  searchProducts?: (q: string) => Promise<void>;
  loadMoreSearchProducts?: () => Promise<void>;
  selectStore?: (id: string) => Promise<void>;
  reorderOrder?: (orderId?: string) => Promise<void>;
  cancelOrder?: (orderId: string) => Promise<void>;
  requestReturn?: (orderId: string, reasonCode: string) => Promise<void>;
  openSupportCase?: (orderId: string, message: string) => Promise<void>;
  trackOrder?: (orderId: string) => Promise<void>;
  setProductCategory?: (cat: string) => Promise<void>;
  setProductSort?: (sort: string) => Promise<void>;
  setVegFilter?: (veg: boolean | null) => Promise<void>;
  setInStockOnly?: (on: boolean) => Promise<void>;
  selectCity?: (slug: string) => Promise<void>;
  saveAddress?: (addr: { lat: number; lng: number; label?: string; citySlug?: string }) => Promise<void>;
  removeAddress?: (id: string) => Promise<void>;
  openProductDetail?: (productId: string) => void;
}

const listeners = new Set<Listener>();

const fallbackFmtPaisa = (p: number) => `₹${Math.round(p / 100)}`;
const fallbackCartTotals = (): CartTotals => ({
  subtotalPaisa: 0,
  savingsPaisa: 0,
  feePaisa: 0,
  taxPaisa: 0,
  totalPaisa: 0,
  remaining: 0,
  progress: 0,
  freeAbove: 0,
  feeKnown: false,
});

// ponytail: stable defaults so useSyncExternalStore selectors never create new refs
let state: Partial<AppState> = {
  cart: null,
  cartStock: null,
  products: [],
  sponsoredIds: [],
  stores: [],
  searchStores: [],
  searchDeliveryByStore: {},
  searchDeliveryPinKey: 'no-pin',
  deliveryPinKey: 'no-pin',
  recentOrders: [],
  notifications: [],
  notifUnread: 0,
  selectedStoreId: '',
  selectedCitySlug: 'gurgaon',
  cities: [],
  categories: [],
  serviceMode: 'grocery',
  bootLoading: true,
  statusMsg: '',
  token: null,
  checkoutStep: null,
  tipPaisa: 0,
  promoCode: '',
  deliveryNote: '',
  deliveryNoteCode: '',
  homeFeed: null,
  fmtPaisa: fallbackFmtPaisa,
  cartTotals: fallbackCartTotals,
  searchLoading: false,
  searchError: null,
  searchTotal: 0,
  searchHasMore: false,
  searchLoadingMore: false,
  searchLoadMoreError: null,
  addressBook: [],
  addressBookError: null,
  addressBookLoading: false,
  selectedCheckoutAddressId: '',
  checkoutPaymentMethod: 'cod',
  youpiUpiAvailable: false,
  paymentStatus: 'idle',
  orderTimeline: null,
  productQuery: '',
  productCategory: '',
  productSort: 'name',
  vegOnlyFilter: null,
  productInStockOnly: false,
};

export function getState(): Readonly<Partial<AppState>> {
  return state;
}

export function setState(partial: Partial<AppState>): void {
  Object.assign(state, partial);
  listeners.forEach((fn) => fn());
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useStore<T>(selector: (s: Readonly<Partial<AppState>>) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}
