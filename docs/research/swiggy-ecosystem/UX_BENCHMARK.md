# Swiggy UX Benchmark (evidence-backed, no invented metrics)

## Observed UX signals
- **Information architecture**: single consumer app aggregates Food + Instamart + Dineout + One + IRCTC train; separate standalone apps for Instamart (50M+), toing (10M+), Dineout (Android), CREW. Verticals share media host + analytics.
- **Service switching**: `CombinedInventoryActivity` + `IMLauncherActivity` + `ComposeHostActivity` suggest in-app vertical switching without app switching.
- **Search/discovery**: `SearchActivity`, `FiltersActivityV3`, `CollectionActivity`, `LandingCollectionListingActivity`, `SearchOnReorderActivity`; discovery launch endpoint `disc.swiggy.com/api/v2/launch`.
- **Cart**: Lynx (webview) cart `foodcart.ViewCartLynxActivity` — web-rendered cart inside native shell; multiple checkout webviews (quick-checkout, mro-cart, steal-deal-dineout-cart).
- **Tracking**: `TrackOrderActivity` + push notification click receivers; chat with rider/customer via `ride.swiggy.com` webview.
- **Membership**: Swiggy One subscription home webview; orange card application; voucher management webview.
- **Offers**: scratch cards activity, referral activities, collection listings, promos host.

## Evidence-backed pain points (from public store reviews, 2025–2026)
- **Cancellation policy**: 100% cancellation fee on ready-made items; users escalate to consumer helpline. (review, 2026-09)
- **Cart mutation on store switch**: item silently removed when restaurant branch changed; extra delivery charges; support unresponsive 15 min. (review, 2025-08)
- **Instamart pricing & refunds**: prices higher than competitors; missing item refund not received. (review, 2026-09)
- **Partner app rating 3.2** (lowest among Swiggy apps) vs consumer 4.4, Instamart 4.6, Dineout 4.7, toing 4.5, Delivery 4.1, Choice 3.8 — partner-facing UX is the weak link.
- **Swiggy Owner (iOS partner) 1.9** rating — severe partner-side dissatisfaction.

## Operational UX observations
- Partner app uses overlay floating bubble for incoming orders (backgrounded operation) — safety/workload concern for riders/partners.
- Complaints via polling service (not push) — latency risk.
- Delivery app has in-app training nuggets (KnowSDK) — suggests onboarding investment.
- Smart push notifications (SmartPNUIService) for contextual rider nudges.

## Accessibility / localization
- Not observed from artifacts. Manifest permissions include accessibility? No explicit. Unknown.
- Multi-locale strings not decoded (apktool unavailable).

## Performance
- Not quantified. No latency numbers invented. New Relic + Sentry present (observability). Compose + Lynx hybrid (performance risk in cart webview).

## What Faltu should benchmark next (when runtime available)
- Order placement time, cart mutation transparency, cancellation fee policy clarity, missing-item refund SLA, partner app task completion time, rider offer acceptance latency.<|end|>>