export { createCartRoutes, cartRoutes } from './routes.js';
export type { CartRouteDeps } from './routes.js';
export { createFavoritesRoutes, favoritesRoutes } from './favorites-routes.js';
export type { FavoritesRouteDeps } from './favorites-routes.js';
export { addFavoriteBodySchema } from './favorites-routes.js';
export {
  getCart,
  addItem,
  removeItem,
  setItemQuantity,
  setItemQuantities,
  favoritesToCart,
  replaceCart,
  clearCart,
  checkout,
  quoteCheckout,
  reorderFromOrder,
  reorderBest,
  pickBestReorderCandidate,
  checkCartStock,
  evaluateCartStock,
  trimCartToStock,
} from './service.js';
export type {
  CartServiceDeps,
  CreateOrderFromCart,
  GetOrderLinesForReorder,
  GetCityDeliveryFees,
  CityDeliveryFees,
  CheckoutResult,
  CheckoutQuote,
  CheckoutQuotePricing,
  CheckoutQuoteKv,
  CartOrderPricingQuote,
  QuoteOrderPricing,
  CheckoutRequestOptions,
  FavoritesToCartResult,
  GetAvailableForCart,
  CartStockCheck,
  CartStockLine,
  TrimCartStockResult,
} from './service.js';
export type { Cart, CartLine, CartItemCustomization } from './types.js';
export type {
  FavoriteLine,
  FavoritesList,
  FavoritesKv,
  ProductNameResolver,
} from './favorites.js';
export type { ReorderCandidate, ListRecentOrdersForReorder, PickReorderCandidate } from './service.js';
export {
  listFavorites,
  listFavoritesWithNames,
  addFavorite,
  removeFavorite,
  clearFavorites,
  configureFavoritesKv,
  MAX_FAVORITES,
} from './favorites.js';
export {
  addItemBodySchema,
  setItemQuantityBodySchema,
  setItemQuantitiesBodySchema,
  replaceCartBodySchema,
  reorderBodySchema,
  checkoutBodySchema,
  checkoutQuoteBodySchema,
  deliveryPinBodySchema,
  applyPromoBodySchema,
} from './validators.js';
export { configureCartKv } from './store.js';
export type { CartKv } from './store.js';
export type { DeliveryPin, PinKv } from './pin.js';
export {
  getDeliveryPin,
  setDeliveryPin,
  clearDeliveryPin,
  configurePinKv,
  MAX_PIN_LABEL_LEN,
} from './pin.js';
export type { SavedAddress, AddressBook } from './pin-book.js';
export {
  listAddresses,
  addAddress,
  removeAddress,
  updateAddress,
  clearAddresses,
  useAddress,
  configurePinBookKv,
  MAX_SAVED_ADDRESSES,
} from './pin-book.js';
