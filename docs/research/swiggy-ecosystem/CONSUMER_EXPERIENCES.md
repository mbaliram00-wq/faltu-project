# Consumer Experiences (Swiggy)

**Status:** Implemented
Basis: `in.swiggy.android` v4.120.0 manifest/activities/strings; official store listing; press releases; instamart.in fetch. Every statement tagged *(O)*bserved in artifact / *(D)*ocumented / *(I)*nferred / *(U)*nknown.

## Sign-up, sign-in, addresses, serviceability

- Login: phone-first (LOGIN/LoginActivityV2, ForgotPasswordOTP; device grants RECEIVE_SMS/READ_SMS for OTP autofill) *(O)*.
- Address: dedicated zones — `AddressActivityV5`, `AddressFormActivityV2`, `SearchLocationActivityV3`, plus smart-nudges `latLngCorrection` *(O)*.
- Serviceability check is gated at address entry before browsing *(D: store listing copy + ubiquitous behavior; order internals U)*.

## Food delivery (primary)

- Discovery: `HomeActivity`/`DashActivity` (dash entry animation), `CollectionActivity`, filters V3, `SearchActivity`, SeoDeeplinkCoordinator for `swiggy.com/menu/.*` web links *(O)*.
- Menu page: `MenuV2Activity`; cart `ViewCartLynxActivity` (**Lynx framework in cart**) *(O)*.
- Ordering path shared with Instamart PDP (`IMPdpActivity`) and a **Combined Inventory** surface (`domcombinedinventory`) — implies one browse/cart domain spanning food+grocery *(O presence; exact merge semantics I)*.
- Tracking + rating: `OrderDetailsActivity`, `InstamartRatingActivity` *(O)*.

## Bolt (10-minute food)

- Separate curated supply + 2 km radius *(D — press)*; on-device proof: dedicated `bolt` DLS icon set + `bolt_order_ringtone.mp3` in Partner app + one-in-ten orders claim *(D)*. Consumer-side wire: separate listing croutons *(O assets only)*.

## Instamart grocery

- Module + standalone app + separate domain (instamart.in; `"site": "https://instamart.in"` string in consumer app) *(O)*.
- Shopping list: `ShoppingListActivity` + V2 search *(O)*; content commerce: `ImReelsActivity` *(O)*; product description + PDP for grocery *(O)*.
- **Print**: `InstamartPrintComposeHostActivity` + `PrintActivity` — implies printable artifacts (label/invoice/POD?) at consumer or store side; exact use *(U)*.
- Maxxsaver: auto-enrolled upsizing discount mechanics *(D)*.

## Dineout + Scenes + digital menu

- `DineoutRestaurantDetailActivity`, gallery, menu, `BookingCardListActivity`, `DineoutScenesActivity`, `EventsDetailActivity` *(O)*.
- Bill payment at venue: `PayBillDineoutActivity`; split bill: `dosplitbill.ContactPickerActivity` *(O)*; digital menu with "live tap" updates *(O)*.
- GIRF festival scale claims *(D — Aug 2025 press release)*.

## Train food (IRCTC)

- Enter PNR/train → station choices → seat delivery; app deep-scheme `swiggyirctc://irctchome` + `IrctcActivity` *(O)*; authorized aggregator per IRCTC eCatering site *(D)*.

## Membership (One family)

- One Lite ₹99/3mo, One ₹299/3mo, One BLCK invite-only ₹299/3mo (Dec 2024) with on-time guarantee, priority support, dining-out perks, partner perks *(D — official releases)*.
- In-app evidence: `dls_ck_one_blck_badge/star/express` icon set + profile icons *(O)*.
- Additional tiers/benefits limits: *(U)*.

## Payments & returns (consumer surface)

- Manifest return schemes expose PSP rails: `upi://pay|mandate`, `juspay://pay`, `credpay://checkout`, `nb://pay` → **Juspay orchestrator + Cred + netbanking + UPI incl. mandates** *(O)*. Others (cards, wallets like LazyPay/Paytm per store copy) *(D)*.
- COD support *(D listing)*.

## Notifications & growth stack

- FCM + POST_NOTIFICATIONS + MoEngage push/in-app *(O)*; scratch cards `ScratchCardsActivity` *(O)*; consent surfaces: `UserPhoneNumberConsentActivity`, `DataShareActivity` *(O — DPDP-style consent UX)*.

## Anti-goals / out of observed range

- No Genie, no Minis entry point found in the installed artifact — consistent with May/Aug 2025 shutdowns *(O — absence only, not proof)*.
- Anything beyond the above (exact menu tree, promo engine UI, search ranking) — *(U)*.
