# Swiggy Partner, Delivery & Fulfillment Operations (static evidence)

## A. Merchant / partner (Restaurant Partner App)

### App identity
- Package `in.swiggy.partnerapp` v19.8.0 (code 397); React Native (`MainApplication`, `MainActivity*`, `index.android.bundle`).
- iOS counterpart: `bundl.swiggy.owner` v9.6.0 ("Swiggy Owner").
- Permissions: 37 (HyperKYC, MoEngage, Firebase, Sentry).

### Observed components
- `MainActivity`, `MainActivityDefault`, `MainActivityGuru` (variant/role split).
- `ComplaintsPollingService` (background complaint polling).
- `OrderFloatingBubbleService`, `FloatingBubbleService` (overlay order bubble).
- `TimerService` (polling timer).
- `NotificationActionHandlerActivity`, `NotificationActionsReceiver`, `MyFirebaseMessagingService`.
- `GuruWidgetProvider` (home-screen widget).
- `HyperKYC` (onboarding verification: doc/face/NFC).
- `RestartServiceReceiver`, `NetworkStatusReceiver`, `PackageReplaceReceiver`, `AlarmReceiver`.

### Observed endpoints
- `partner.swiggy.com` (partner portal)
- `rms.swiggy.com` (restaurant management system)
- `vhc-app.swiggy.com`, `vhc-composer.swiggy.com` (vendor help center / composer)
- `vas-portal.swiggy.com` (value-added services)
- `partner-helpcenter.swiggy.com`
- `analytics.swiggy.com`

### Inferred workflows
- Order acceptance/rejection, prep status, menu/availability management via RMS.
- Complaint polling service → push notifications → action handlers (accept/reject/ready).
- Floating bubble overlay for incoming orders while app backgrounded.
- HyperKYC for partner onboarding (document + face + NFC).
- Guru variant = higher-tier/manager experience; widget for quick status.

### Unknown
- Menu editing API, stock toggles, promo management, settlement/payout screens, analytics dashboards, complaint resolution SLA, rating management.

## B. Delivery Partner App

### App identity
- Package `in.swiggy.deliveryapp` v11.85.3 (code 118503); native (not RN).
- Permissions: 33.

### Observed components
- `activity.MainActivity`, `activity.camera.CameraActivity`.
- `core.services.DeliveryForegroundService` (persistent foreground service).
- `core.services.fcm.SwiggyFCMService` (push).
- `core.services.quicklaunch.QuickLaunchService`.
- `core.services.smartpn.SmartPNUIService`, `LegacySmartPNUIService` (smart push notifications).
- `core.knowSDK.ui.*` (KnowMainActivity, KnowNuggetsActivity, KnowHotlineFormView, KNNuggetActivity) — in-app training/knowledge nuggets.
- `core.smslistener.SmsReceiver`, `core.utils.notification.SmartSuggestionsClickReceiver`.
- `cropper.fileprovider`, image pickers.

### Observed endpoints
- `ride.swiggy.com` (+ `/chat`, `/chat-list`, `/de-cx-webview-chat`) — rider chat with customer/support.
- `super-app.swiggy.com`.
- `stores.swiggy.com/generate-token`.
- `driver-media-assets.swiggy.com/roadrunner-assets/...` (rider UI assets: pickup/delivery/instamart/choice overlays).
- `analytics.swiggy.com`.

### Inferred workflows
- Order offer → accept/reject → pickup → navigate → deliver → proof (camera).
- Foreground service keeps location/tracking alive; FCM for offers.
- Smart PN = contextual push suggestions.
- KnowSDK = micro-training for riders (nuggets/hotline).
- Chat with customer via ride.swiggy.com webview.
- Separate overlays for Swiggy vs Instamart vs Choice deliveries (multi-vertical rider).

### Unknown
- Earnings/incentive screens, payout schedule, availability toggle, scheduling, failed-delivery flow, reassignment, rating, support escalation.

## C. Choice Delivery Partner App
- Package `in.swiggy.deliveryapp.choice`, 500K+ downloads, 3.8 rating.
- Not installed; only store metadata. Likely a lighter rider product for "choice" deliveries. Not analyzed.

## D. Vendor / Picker App (dark store)

### App identity
- Package `com.swiggy.swiggyvendorapp` v16.1 (code 346); React Native.
- Permissions: 38.

### Observed endpoints
- `picker.swiggy.com`, `picker.swiggy.com/alcohol`.
- `picker-api-gateway.swiggy.com`.
- `dp-uat.swiggyops.de` (dark-store ops, UAT).
- `instamart-media-assets.swiggy.com`.

### Inferred workflows
- Picker scans/picks items in dark store; alcohol handling (age verification).
- Gateway-mediated inventory updates to backend.
- UAT endpoint suggests dark-store ops tooling.

### Unknown
- Picklist UX, substitution at pick time, out-of-stock handling, picker earnings, store assignment, batch picking.

## E. Instamart fulfillment (inferred, no dedicated app observed beyond picker)
- Dark store = platform-owned inventory (Faltu's Mode Q analog).
- `CombinedInventoryActivity` in main app suggests unified food+grocery browsing.
- `stores.swiggy.com/instamart/search` for catalog search.
- Substitution: store reviews mention missing item refunds; client shows substitution? Not visible in manifest (no substitution activity named). Possibly in cart Lynx webview.

## F. Support & complaint resolution
- Partner: `ComplaintsPollingService` (polling-based, not push).
- Main app: `ChatBotScreenActivity`, `MultiChatActivity`, `ChatBubbleService`.
- Unknown: ticketing backend, SLA, refund automation.

## G. Shared capabilities (inferred)
- Common media asset host `media-assets.swiggy.com` with per-vertical subdomains (instamart, toing, dineout, driver).
- Analytics via `analytics.swiggy.com/message-set`.
- MoEngage push, Firebase, AppsFlyer attribution, Sentry crash reporting, New Relic APM.
- HyperKYC for partner onboarding; Hyperverge KYC SDK.