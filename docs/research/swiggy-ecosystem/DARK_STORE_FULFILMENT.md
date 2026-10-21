# Dark Store Fulfilment (Swiggy Instamart) — IM Retails Tasks

**Status:** Implemented
Basis: `com.swiggy.swiggyvendorapp` v16.1 APK; KnowNuggets SDK activity census; RN bundle keyword census; string pool. Tags *(O)/(D)/(I)/(U)*.

## Identity

- Package `com.swiggy.swiggyvendorapp`, display name **“IM Retails Tasks”** (16.1).
- One app for dark-store staff (picker/packer/attendant role mix) — **no separate picker/packer/manager apps** found *(O)*; role gating inside one auth surface *(I)*.
- Auth: **Firebase phone auth** + recaptcha *(O)*.

## Operating core (KnowNuggets + RN web-hosted screens)

| Capability | Evidence strength |
|---|---|
| Attendance with geo-check (`AttendanceGeoMapActivity`, camera) | *(O)* |
| Shift scheduling (`AvailabilityCreate/PreferenceActivity`, `EditShiftAttendance`) | *(O)* |
| Barcode scan (`BarCodeActivity`, Huawei variant) | *(O)* |
| Training/courses (`CourseDetailActivity`), forms (`FormFolderDetailList`, PDF share, responses) | *(O)* |
| Audit forms (`rect_audit_form`, `layout_issue_audit_form_response`) | *(O)* |
| Community & async comms (chat, group member list, comments, media center) | *(O)* |
| Announcements (`KnowAnnouncementActivity`) | *(O)* |
| Blocking interventions (`BlockingNuggetActivity`) — forced content gate | *(O)* |

## Fulfilment flow (cross-referenced bundle tokens)

```
inwarding (scan) → shelf/putaway → demand-informed stock placement
picking (Pick 216 mentions) → picker QC (camera: expiry date/quantity/special SKU)
packing (Pack 142) → staging (10) → dispatch/handover (41+17) → rider pickup
```

- Picker QC screens enforce **expiry checks, quantity checks, special-SKU handling** via captured photos *(O — dedicated image assets)*.
- Short/ Damage/ Rejection handling: `short` (26), `damage` (38), `rejection` (3), `shrink` (2), `expiry` (27) *(O tokens; procedure detail U)*.
- Catalog & tax maintenance inside store ops: `variant` (41), `tax` (41), `price` (12), `catalog` (9) *(O)*.
- Replenishment: `replenish` (10) + `inventory` (26) *(O)*; stock-accuracy audit process detail *(U)*.
- `substitut` (1 hit) — substitution capability barely present in store app ⇒ substitutions likely handled mostly on the consumer-side offer/accept flow *(I)*.
- `pick_earns`/`badge` + money bags (`picker_earnings_money_bag.webp`) ⇒ **picker-level productivity/earnings surfaces** exist *(O)*.

## Consumer side hand-offs seen elsewhere

- `InstamartPrintComposeHostActivity` in the consumer app — printable artifacts tied to shopping flow *(O presence; function U)*.
- `imOverlay` mini overlay + blocking loader — shopper-facing availability/product-limitation UX *(O)*.

## What this means for Faltu's `dark-store-web` + `picker-web`

- Real Swiggy store apps are built around **scan-first flows, not free-form lists**: barcode every step of inwarding/picking/QC.
- **Photo QC with enforced focus points** (expiry, quantity, special SKU) beats text-only shortfall notes.
- **Attendance + shift state** gates staff permissions deeply (swiggy pattern: can't pick before attendance).
- Training/announcement via same SDK ⇒ operator upsell/drop-off education is in-app, not a separate wiki.

## Unknowns

- Exact pick-path optimizer, slot-based picklesson assignment, wave batching, waste reconciliation steps never surfaced in artifacts *(U all)*.
- Store sizing/geometry config, freezer/cabin zones, shelf-address scheme *(U)*.
