# Swiggy Application & Surface Inventory

**Status:** Implemented
Every entry: evidence-backed status + how it was verified. Package IDs below are read from the actual installed APKs / Play listings, not guessed.

## A. Consumer apps & experiences

| Surface | Identity | Type | Status | Evidence |
|---|---|---|---|---|
| Swiggy (consumer) | `in.swiggy.android` v4.120.0 (1865) | App (food + Instamart + Dineout + more) | **Verified active** | APK pulled from device 2026-10-21 (sha256 `659488…`); Play listing "Swiggy: Food Instamart Dineout" |
| Instamart — integrated | module in `in.swiggy.android` (`imPdp`, `imshoppinglist`, `imReels`, `IMLauncher`…) | Module | **Verified active** | Manifest activities + DLS assets |
| Instamart — standalone | `in.swiggy.android.instamart` | App | **Verified active** | Play listing; not installed on device → not REA-inspected |
| Instamart web | instamart.in (+ /instamart on swiggy.com) | Web | **Verified active** | Fetched 2026-10-21: live store, price/discount/“4 MINS” ETA model |
| Dineout | module in consumer app (`dineout.*`/`dinersone.*` activities) + swiggy.com/dineout | Module + web | **Verified active** | Aug 2025 GIRF press release (40k+ restaurants, 50+ cities); rebrand dropping “Swiggy” prefix |
| Bolt (10-min food) | programme inside consumer app food page | Programme | **Verified active** | press release (Oct 2024, 6 cities) → 500+ cities (May 2025) → 700 cities (late 2025 incl. Livemint); ringtone assets in partner APK |
| Food on Train (IRCTC eCatering) | module; schema `swiggyirctc://`, `IrctcActivity` | Module | **Verified active** | Deep link in manifest; swiggy.com/order-food-online-in-train; IRCTC eCatering site lists Swiggy as authorized aggregator; PNR flow |
| Scenes | module under Dineout (`DineoutScenesActivity`, event detail) | Module | **Verified active** | Dec 2024 launch coverage (live music/parties at partner venues, competitor to Zomato District); live event URLs on swiggy.com/scenes |
| Swiggy One / One Lite / One BLCK | membership family inside consumer app | Membership tiers | **Verified active** | Dec 11 2024 One BLCK press release (₹299/3mo invite-only; on-time guarantee, priority support, dining perks); One Lite ₹99 (Oct 2023); `dls_ck_one_blck*` assets in consumer APK |
| Maxxsaver | Instamart feature (auto-enrolled savings at cart > ₹1000) | Feature | **Verified active** | Moneycontrol/YourStory Apr–May 2025; still in promotional use later 2025 |
| InsanelyGood / Daily | Instamart house brands | Programme | **Partially verified** — mentioned in press/about ecosystem, not independently re-verified on-device | marking as partially verified |
| SNACC (15-min food) | standalone app, Bengaluru+Gurugram pilot | App | **Removed** (Feb 2026, ~1 year after Jan 2025 launch) | Medianama / Inc42 shutdown reports |
| Pyng (professional services) | standalone app, consumer + seller sides | App marketplace | **Removed** (announced closure by Oct 31 2025) | Inc42 exclusive + seller notifications |
| Swiggy Genie (hyperlocal pickup/drop) | module → service | Service | **Removed** (May 2025, “operational constraints”) | India Today May 6 2025 + coverage |
| Swiggy Minis (zero-commission storefronts) | standalone app + mini sites | SaaS platform | **Removed** (Aug 10 2025) | Moneycontrol/ET; had pivoted to link-in-bio Jul 2024 |
| Swiggy Seva / Alia / District / MealBuddy et al | rumored/similarly named third-party apps | — | **Not Swiggy** / not observed | Do not attribute; no evidence in any artifact |

## B. Restaurant/merchant ecosystem

| Surface | Identity | Status | Evidence |
|---|---|---|---|
| Swiggy Partner (app) | `in.swiggy.partnerapp` v19.8.0 (397) | **Verified active** | APK pulled (sha256 `f09339…`); React Native bundle + strings; label “Swiggy Partner” |
| Partner web | partner.swiggy.com (+ `vendor-portal.production.singapore.swiggy.cloud`, staging `vendor-portal.staging.singapore.swig.gy`) | **Verified active** (hosts registered as App Links in partner APK manifest) | manifest deep links |
| Onboarding/KYC SDKs | HyperVerge HyperKyc + HyperSnap in APKs; Spyne AI foodsdk for menu photography | **Verified** (bundled; usage contexts inferred) | apk content |
| Restaurant device orders | order ringtones incl. `new_order_ringtone`, `bolt_order_ringtone`, `prep_delayed_ringtone`, `an_order_just_got_cancelled` | **Verified** | aapt strings |

## C. Delivery-partner ecosystem

| Surface | Identity | Status | Evidence |
|---|---|---|---|
| Swiggy Delivery (rider app) | `in.swiggy.deliveryapp` v11.85.3 (118503) | **Verified active** | APK pulled (sha256 `649000…`); label “Swiggy Delivery” |
| Separate Instamart rider app | none found on Play/device | **Not found** — grocery riders appear to use the same Delivery app; IM dark-store role changes pickup leg. **Unknown** whether an iOS/region variant exists | package search + Play queries |
| Rider web | ride.swiggy.com | **Verified active** (App Link host, `swiggydelivery://` + `swiggyfooddelivery://` schemes) | manifest |
| Village/company legacy | scheme host `www.superdeapp.com` in manifest | **Unverified** — legacy/acquired surface, not observed live | manifest only |

## D. Instamart dark-store operations

| Surface | Identity | Status | Evidence |
|---|---|---|---|
| IM Retails Tasks | `com.swiggy.swiggyvendorapp` v16.1 (346) | **Verified active** | APK pulled (sha256 `2ea81b…`); label **“IM Retails Tasks”** |
| Role split picker/packer/manager apps | single app covering attendance, shifts, scanning, picking, packing QC, audits, training via KnowNuggets SDK | **Verified** (one app) | activity list + bundle keyword census; no separate picker/packer/manager packages found |

## E. B2B

| Surface | Status | Evidence |
|---|---|---|
| Lynk (FMCG distribution, acquired Jul 2023) | **Divested/divesting** — Udaan agreed to acquire Swiggy’s Lynk business (2025, share-swap, ~₹500 cr EV) | Reuters Jul 2023 acquisition; Udaan deal coverage 2025 |

## F. Corporate/platform surfaces

| Surface | Status | Evidence |
|---|---|---|
| swiggy.com (+ hyphenated App Links hosts `hyperlink.swiggy.com`, `p.swiggy.com`, Branch one-link domains) | **Verified active** | manifest deep links |
| MoEngage marketing automation | **Verified** bundled in all 4 apps | SDK activities in every manifest |
| Branch attribution (`*.app.link`, `*.onelink.me`) | **Verified** | partner manifest |
| Help/support center | **Partially verified** — exists publicly, not crawled in depth | web presence |

Anti-flood note: **do not infer a separate app from a business/feature name.** Verified map: 4 Android apps, ~6 web surfaces, 1 membership family, numerous in-app modules. Four side experiments are confirmed dead, Lynk confirmed sold/divesting.
