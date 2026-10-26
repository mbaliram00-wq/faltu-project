# Swiggy Conceptual System Architecture (evidence-based)

Classification per component: **O** = directly observed, **S** = static artifact, **D** = public doc, **I** = inferred, **U** = unknown.

```
[Consumer clients]
  Android main app (O/S)  iOS app (O)  Web (blocked)  toing (store only)
        | HTTPS
        v
[Edge / API hosts]  app.swiggy.com  profile.swiggy.com  disc.swiggy.com  stores.swiggy.com
  chkout.swiggy.com  payments.swiggy.com  maps.swiggy.com  fna.swiggy.com  fulfillment-middleware.swiggy.com
        |
        v
[Identity]  profile.swiggy.com (sms/whatsapp/call OTP, IRCTC journey)  (S/I)
[Discovery] disc.swiggy.com /launch; stores.swiggy.com/instamart/search  (S)
[Catalog/Media] media-assets.swiggy.com, *-media-assets.swiggy.com  (S/O)
[Cart/Checkout] chkout.swiggy.com; payments.swiggy.com (Juspay hyper)  (S)
[Order/Payment] payments.swiggy.com; webviews swiggy-money  (S/I)
[Tracking] maps.swiggy.com; fulfillment-middleware.swiggy.com  (S/I)
[Notifications] analytics.swiggy.com/message-set; MoEngage/FCM  (S/I)
        |
[Partner clients]  Partner app (RN)  Owner iOS  Delivery app  Vendor/picker app
        | HTTPS
        v
  partner.swiggy.com  rms.swiggy.com  vhc-*  vas-portal  partner-helpcenter
  ride.swiggy.com  super-app.swiggy.com  picker.swiggy.com  picker-api-gateway.swiggy.com
  driver-media-assets  (S)
```

## Observed (static artifact)
- Multi-host API surface split by function (profile, discovery, stores, checkout, payments, maps, fulfillment) — suggests service-oriented backend behind hosts.
- Asset CDNs per vertical (media-assets, instamart-media-assets, toing-media-assets, dineout-media-assets, driver-media-assets, vendor-media-assets).
- Payment via Juspay hyper bundle + chkout.swiggy.com + payments.swiggy.com.
- Analytics via analytics.swiggy.com/message-set.
- Real-time-ish: MoEngage push, FCM, Sentry, New Relic.

## Inferred
- Order state machine with prep/ready/dispatch/deliver/cancel/refund (from component names + store reviews).
- Dispatch rider assignment + live location (maps.swiggy.com, fulfillment-middleware, DeliveryForegroundService).
- Dark-store picker flow (picker.swiggy.com, picker-api-gateway, CombinedInventoryActivity).
- Substitution likely handled in cart/checkout webview (no dedicated activity named) — unknown.

## Unknown
- Exact backend service boundaries, DB schemas, dispatch algorithm, ETA model, ranking/personalization, payment state machine, refund automation, support ticketing backend, fraud system, experiment platform.
- Whether a single monolith or microservices behind hosts — not observable.
- Scylla/Temporal/Kafka etc. — no evidence; do not claim.<|end|>