# End-to-End Journeys (Swiggy, evidence-based)

**Status:** Implemented
Journey steps reconstructed from artifacts; steps that could not be confirmed in-artifact are marked *(I)* inferred or *(U)* unknown. Exceptions are first-class sections — that is where most Faltu value lives.

## 1. Consumer — food order (happy path)

| # | Step | Evidence |
|---|---|---|
| 1 | Location/address selection, serviceability gate | Address V2/V5, SearchLocation V3, latLng correction *(O)* |
| 2 | Discover via home/collections/filters/search/SEO links | Dash, Collection, FiltersV3, SeoDeeplink *(O)* |
| 3 | Menu page curation, variant/add-on choices | MenuV2 *(O)* |
| 4 | Cart state held in Lynx view (ViewCartLynx) | *(O)* |
| 5 | Offer/membership benefits auto-applied (One/BLCK) | *(I from DLS + D)* |
| 6 | Checkout: UPI-mandate/NetBanking/Juspay/Cred/wallet/COD (returns to listed schemes) | manifest *(O)* |
| 7 | Partner app rings, accept, prep timer run | Partner apk tokens *(O)* |
| 8 | Bolt channel: 10-min promise on smaller radius curated food | press *(D)* |
| 9 | Rider offers; batch rules *(U)*; en-route + live status | background location *(O)* + store listing copy *(D)* |
| 10 | Handover to rider, in-flight, POD/call if needed | both apps *(O)* |
| 11 | Delivered, rated | ratedorders UI *(O)* |

### Exceptions (each is a real product surface, not an after-thought)

- **Restaurant can't fulfil:** partner auto-ring then cancel audio confirms decisions chain *(O)*; refund path via same payment instruments *(I)*.
- **Prep delayed:** dedicated alarm ringtone signals ongoing delay management on partner side *(O)*; push to customer *(I)*.
- **Item unavailable mid-cook:** flows exist for reimburse/rating hand-off *(U mechanics)*.
- **Login limits:** `LoginLimitErrorActivity` shows Swiggy sees login-rate abuse as a named CX state *(O — direct)*.
- **ForceUpdate gate** before any flow: `ForceUpdateActivity` *(O)*.

## 2. Consumer — Instamart grocery order

- Address→IM launcher→(standalone PDP/reels/shopping-list)→cart→Combined Inventory possible→UPI/juspay/cred again→**store-side**: attendance→scan inwarding→picking (with QC camera per expiry/quantity/special SKU)→packing→staging→**dispatch/handover** token→rider app→dark-store pickup→deliver.
- Exception flows in store app: `short` (short pick), `damage`, `rejection`, expiry rejection, shrink audits *(O tokens; step detail U)*. Substitution plays a small on-device role (`substitut` ×1) — most substitution logic sits on the consumer/shop surface *(I)*.

## 3. Restaurant partner journey

- Onboard: KYC (HyperKyc) + guided menu shoots (Spyne SDK)→outlet/live→receive `new_order_ringtone`→accept/mark ready with `handover` timer→Bolt: special ring→payout/invoice list (`payout` 209 mentions)→ads/campaigns (selferve)→insights (70)→disputes via chat.
- Multi-outlet acceptance intro exists → partner handling >1 storefront in one app *(O)*.
- Cancellation from either side is loud, with a dedicated audio frame *(O)*.

## 4. Dark-store staff journey

- Login (Firebase)→attendance geo+photo→assigned shift→(announcements/training gates)→scan-based inwarding→picking against live orders with QC checkpoints→packing→staging→handover to rider→shift leave.
- Every step in app-side forms/cameras/scanners; nothing done outside app.
- Audit trail: audit forms + issue-response layouts exist in-APK *(O)*.

## 5. Delivery rider journey

- Firebase phone→HyperSnap KYC→attendance/shift login→offers→accept/reject (`swiggydelivery://` + `ride.swiggy.com` bridging)→pickup (restaurant or dark store—contextual)→navigate (maps agent perms for Samsung/Huawei)→POD (crop)→hand over→earnings.

## 6. Dining (Dineout) + train

- Browse/reserve/pay-bill at restaurant via `PayBill`; split bill through contact picker; digital menu live updates; Scenes adds events/ticket purchase entry.
- Train: search IRCTC→PNR→station choices→seat delivery pick→order.

```mermaid
sequenceDiagram
  participant C as Consumer
  participant PS as Payment rails
  participant G as Gateway (obs only)
  participant R as Restaurant App
  participant D as Rider App
  C->>G: place order
  G->>PS: initiate (UPI/Juspay/Cred/NB)
  PS-->>C: success deep-link return
  G--)R: new order (ring)
  R->>R: prep timer
  R-->>G: handover
  G--)D: offer→assign
  D->>D: pickup/POD
  G--)C: status push (MoEngage/FCM)
  Note over D: exceptions handled in-app: unreachable, cancel, close
```
