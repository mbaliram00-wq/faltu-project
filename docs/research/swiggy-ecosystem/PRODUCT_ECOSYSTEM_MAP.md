# Product Ecosystem Map

**Status:** Implemented
Evidence basis: installed APKs (4), manifests, string pools, bundles, official press releases. Diagram edges are *Observed* (client artifact) unless noted (D) documented / (I) inferred.

```mermaid
flowchart LR
  C["Consumer App\nin.swiggy.android"]
  IS["Instamart Standalone\nin.swiggy.android.instamart\n+ instamart.in"]
  DW["swiggy.com web\n(menu/SEO links)"]

  subgraph Modules["Consumer modules (one app)"]
    F["Food Delivery"]
    IM["Instamart grocery"]
    DO["Dineout\n(booking, bill pay,\nsplit bill, scenes)"]
    SC["Scenes\n(events/live music)"]
    TR["Train Food (IRCTC PNR)"]
    BO["Bolt (10-min food)"]
    ONE["One / One Lite /\nOne BLCK membership"]
  end

  PA["Partner App\nin.swiggy.partnerapp (RN)"]
  PW["partner.swiggy.com\nvendor-portal…swiggy.cloud"]
  DA["Delivery App\nin.swiggy.deliveryapp (RN)"]
  RW["ride.swiggy.com"]
  VE["IM Retails Tasks\ncom.swiggy.swiggyvendorapp (RN)"]
  PSR["PSP surface:\nUPI / Juspay / Cred\n(deep-link returns)"]
  M["MoEngage CRM/notifications"]
  BR["Branch attribution"]
  FKYC["HyperVerge KYC\n(SDK)]"]

  C --- F & IM & DO & SC & TR & BO & ONE
  C --- IS
  DW --- C
  C --> PSR
  C & PA & DA & VE --> M
  PA -- KYC/photography --> FKYC
  F & BO --> PA
  IM --> PA
  F & BO & IM --> DA
  IM --> VE
  PA <--> PW
  DA <--> RW
  PA --> BR
```

Read: consumer app is a **module host** — food, grocery, dining-out, events, train food, Bolt, membership all live in one binary and share one identity/address/payment surface. Both Partner and Delivery apps are separate RN apps, and Instamart dark-store ops is a third RN app (`IM Retail Tasks`).

## Service boundaries (verified)

- **One identity, one address book, one cart for the consumer app** — activities `AccountContainer`, `AddressActivityV2/V5`, `RequestAddressActivity`, `ViewCartLynxActivity`, `OrderDetailsActivity` are app-level.
- **A "combined inventory" experience exists** — `dombinedinventory.ui.CombinedInventoryActivity` shows a food+grocery combined browse/cart surface.
- **Dineout is powerful but separate domain**: restaurant detail, gallery, menu, digital-menu live tap, split bill via contact picker, `PayBillDineout` (bill payment), Scenes events.
- **Train food** is a separate journey entry (`swiggyirctc://irctchome`, station+PNR, seat delivery) bridged inside the same app.
- **Bolt** is a food-page tile + curated restaurant set + `bolt_order_ringtone.mp3` in Partner app → separate order channel with its own partner-side alert.
- **Membership tiers (One Lite / One / One BLCK)** unlock free delivery/surge removal/all-in perks across food+Instamart+Dineout; `dls_ck_one_blck_express` icons imply express/on-time benefits surface.
- **MaxxSaver** is an Instamart pricing/loyalty mechanic (> ₹1000 cart → savings, auto-enrolled).
- **Partner Program** handles onboarding → catalog/menu → orders (with Bolt channel + prep delays) → analytics/campaigns → payouts → dispute chat.
- **Delivery App** = KYC + attendance/shifts + order ride flow + earnings. KnowNuggets also runs courses + hotline (support/incident) + community chat.
- **Instamart dark-store ops** runs as a **different app**: IM Retails Tasks (attendance, shifts, scan-based inwarding/picking/packing QC, audits, training). Store flow hands over to the same rider network (D).

## Dead/unsold (verified, excluded from Faltu scope)

- SNACC — removed Feb 2026.
- Pyng — removed Oct 2025.
- Minis — removed Aug 2025.
- Genie — removed May 2025.
- Lynk — divested to Udaan (2025).

(C) consumer ↔ (P) partner ↔ (D) delivery ↔ (S) store — sequence diagram of grocery order handoff, evidence-verified at hand-off points:

```mermaid
sequenceDiagram
  participant C as Consumer App
  participant PA as Partner App
  participant VE as IM Retails Tasks
  participant DA as Delivery App
  C->>C: pick address (serviceability gate)
  C->>C: checkout (UPI/Juspay/Cred/COD)
  VE->>VE: attendance/shift assign (KnowNuggets)
  VE->>VE: picking + QC (expiry/quantity)
  VE->>VE: packing + staging + handover
  DA->>DA: shift log-in, offer accept
  DA->>DA: navigate → dark-store pickup handover
  DA->>DA: deliver + POD (photo crop)
  C->>C: order tracking + rating
  Note over PA,Dineout: restaurant flow analog: accept/reject, prep-timer, handover to rider
```
