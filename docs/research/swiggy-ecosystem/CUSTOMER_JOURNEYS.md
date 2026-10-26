# Swiggy Customer Journeys (unauthenticated, static-evidence based)

Source: main app manifest components + endpoint strings + store listing. No runtime observation; no purchase completed. Web journeys blocked (WAF).

Scope note: Sections 11–14 cover Swiggy verticals outside Faltu's implementation scope (food + grocery only) and are research references.

## 1. First launch / onboarding / auth
- Entry: `Splash`/`HomeActivity` (not named explicitly; `HomeActivity`, `DeepLinkActivity`, `SeoDeeplinkCoordinatorActivity`).
- Auth: `LoginActivity`, `LoginActivityV2`, `SignUpActivityV2`, `ForgotPasswordOTPActivityV2`, `LoginLimitErrorActivity`.
- Observed endpoints: `profile.swiggy.com/api/v2/app/sms_otp`, `/api/v3/app/sms_otp`, `/api/v3/app/whatsapp_otp`, `/api/v3/app/request_call_verification`, `profile.swiggy.com/api/v1/catering/irctc/journey`.
- Permissions: location (coarse/fine), camera, SMS (read/receive/send), contacts, storage, biometric, notifications, bluetooth, phone state.
- Unknown: exact OTP verification flow, session token shape, account deletion.

## 2. Location selection & serviceability
- Components: `SearchLocationActivityV3`, `AddressActivityV2/V5`, `EditAddressActivity`, `RequestAddressActivity`, `LatLngCorrectionActivity`.
- Feature: `feature.address.smartNudges`.
- Unknown: serviceability radius, city detection, geocoding provider.

## 3. Food discovery (home/search/catalog)
- Components: `HomeActivity`, `SearchActivity`, `SearchOnReorderActivity`, `CollectionActivity`, `LandingCollectionListingActivity`, `FiltersActivityV3`, `MenuV2Activity`, `ComposeHostActivity`.
- Assets: `assets-aggregator/main_v3.json`, `toing_main_v3.json`, `snacc_main_v3.json` (multiple vertical aggregators).
- Hosts: `www.swiggy.com/restaurants`, `/menu/`, `disc.swiggy.com/api/v2/launch` (discovery launch).
- Unknown: ranking algorithm, personalization model.

## 4. Restaurant/store selection & item details
- Components: `MenuV2Activity`, `InstamartProductDescriptionActivity`, `IMPdpActivity` (Instamart PDP), `CombinedInventoryActivity`.
- Media: `media-assets.swiggy.com/Food`, menu images.
- Lynx: `foodcart.ViewCartLynxActivity` (webview-based cart).

## 5. Customization, quantities, cart & pricing
- Cart: `foodcart.ViewCartLynxActivity` (Lynx webview cart), `ViewCart`.
- Instamart: `ShoppingListActivity`, `ShoppingListV2Activity`, `ShoppingListSearchActivity`.
- Checkout hosts: `chkout.swiggy.com`, `payments.swiggy.com/static-html/quick-checkout-main-app-cart/`, `.../mro-cart-main-app/`, `.../static-steal-deal-dineout-cart/`.
- Pricing: surge fee, delivery fee, platform fee likely at checkout; not observable.

## 6. Address selection, checkout & payment states
- Address components (above).
- Payments: Juspay hyper bundle (`assets/juspay`), `payments.swiggy.com`, `payments-staging.swiggy.com`, `webviews.swiggy.com/swiggy-money/`.
- Store listing advertises: VISA/MC credit & debit, net banking, Paytm, FreeCharge, MobiKwik, Sodexo meal cards, COD, LazyPay.
- Unknown: payment state machine, retry, 3DS.

## 7. Order confirmation, preparation, dispatch & tracking
- Components: `OrderDetailsActivity`, `TrackOrderActivity`, `TrackNotificationClickedBroadCastReceiver`, `OrderDetailsReceiver`.
- Notifications: `ChatNotificationReplyReceiver`, `KabootarBroadcastReceiver`, `NotificationClickedBroadcastReceiver`.
- Hosts: `fulfillment-middleware.swiggy.com`, `maps.swiggy.com`, `fna.swiggy.com`.
- Reels: `ReelsActivity`, `ImReelsActivity` (shoppable reels).
- Unknown: live ETA, rider assignment, map tracking internals.

## 8. Cancellation, unavailable items, substitution & refunds
- Components: `RatingActivity`, `InstamartRatingActivity`.
- Observed from store reviews: cancellation fee 100% on ready-made items; cart item silently removed on store switch; Instamart missing item refund complaints.
- Unknown: substitution UX, refund timelines, partial refunds.

## 9. Complaints, order history & account management
- Components: `MultiChatActivity`, `ChatBotScreenActivity`, `ChatBubbleService/V2`, `SettingsActivity`, `SettingsUpdateActivity`, `AccountContainerActivity`.
- Features: `feature.diagnostics`, `feature.filters`, `feature.collection`.
- `webviews.swiggy.com/my-account/account-statement/`, `/feedback/menu.html`, `/feedback/uninstall_ceo_feedback.html`.

## 10. Membership, offers & promotions
- Components: `ScratchCardsActivity`, `ReferralActivity/ReferralSearchActivity/ReferralXMLActivity`, `CollectionActivity`.
- Webviews: `webviews.swiggy.com/swiggy-one-subscription/home/`, `/orange-card/application_start/`, `/portal-static-page/voucher_management/`.
- Hosts: `promos.swiggy.com`, `insanelygood.swiggy.com`, `instamax.swiggy.com`.
- Store listing: Swiggy One (free delivery, no surge, extra discounts), Pocket Hero picks, up to 60% off.
- Scratch cards, referral, orange card (likely Swiggy One credit card).

## 11. IRCTC train food ordering
- Component: `IrctcActivity`.
- Endpoint: `profile.swiggy.com/api/v1/catering/irctc/journey`.
- Webviews: `webviews.swiggy.com/portal-static-page/irctc_address_change/`, `/irctc_pnr_search/`.
- Media: `media-assets.swiggy.com/Irctc_Food`.
- Store listing documents train delivery to seat.

## 12. Instamart grocery (inside main app)
- Components: `IMLauncherActivity`, `InstamartProductDescriptionActivity`, `IMPdpActivity`, `ShoppingListActivity/V2`, `CombinedInventoryActivity`, `ImReelsActivity`, `InstamartRatingActivity`, `ImBlockingLoaderActivity`.
- Hosts: `stores.swiggy.com/instamart/search`, `www.swiggy.com/instamart`, `instamart-media-assets.swiggy.com`.
- Assets: `assets-aggregator/im_main_v3.json`, `InstamartAssets/*`.
- Store listing: 30K+ SKUs, 120+ cities, 6am–late.

## 13. Dineout (inside main app)
- Components: `DineoutScenesActivity`, `DineoutRestaurantDetailActivity`, `BookingCardListActivity`, `DineoutGalleryActivity`, `DineoutMenuActivity`, `PayBillDineoutActivity`, `DoDigitalMenuActivity`, `DigitalMenuLiveTapActivity`, `DineoutScenesActivity`.
- Hosts: `www.dineout.co.in`, `dineout-media-assets.swiggy.com`, `dinersone-proxy.swiggy.com`, `webviews.swiggy.com/swiggy-dineout`.
- Store listing: up to 50% flat, 40K+ restaurants, 40 cities, pre-booking, HDFC card extra 15%.

## 14. Toing (separate app, not installed)
- Only store metadata (Play/iOS) + main app assets reference `toing_main_v3.json` and `toing-media-assets.swiggy.com`.
- Likely a value-tier food app; exact UX unverified.

## 15. Edge states / empty / errors
- Not directly observed (no runtime). Store reviews indicate:
  - Silent cart mutation on store switch (item removed, extra delivery charges).
  - No response from support for 15 minutes.
  - Missing item refund not received.
  - 100% cancellation fee on ready-made items.
- App has `ForceUpdateActivity`, `SystemCheckActivity`, `QuickOverlayActivity` (system gating).

## 16. Reels / content commerce
- `ReelsActivity`, `ImReelsActivity` (shoppable short video), media assets lottie.
- Unknown: feed ranking, ad insertion.