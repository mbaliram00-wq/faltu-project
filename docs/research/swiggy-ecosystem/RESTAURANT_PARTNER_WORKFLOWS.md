# Restaurant Partner Workflows (Swiggy)

**Status:** Implemented
Basis: `in.swiggy.partnerapp` v19.8.0 APK (RN bundle 16.7 MB mined by keyword census), manifest, string pool, Partner web hosts. Tags: *(O)* observed in artifact / *(D)* documented / *(I)* inferred / *(U)* unknown.

## Apps & portals

| Surface | Role |
|---|---|
| `in.swiggy.partnerapp` (RN + **HotUpdater** OTA) | daily operations |
| `partner.swiggy.com` (App Link) | partner web |
| `vendor-portal.production.singapore.swiggy.cloud` (+ staging `…swig.gy`) | web vendor portal — App Link hosts point there; the app opens web modules in-app too |

## Onboarding & KYC

- Identity verification: **HyperVerge HyperKyc** + web-core flows (activities in APK) *(O)*; HyperSnap face/liveness also bundled *(O)*.
- Menu photography: **Spyne AI foodsdk** — guided menu-item food shoots, drafts, processed images, reshoot *(O — “swiggyshoot” classes)*.
- Implication: menu media quality is enforced at onboarding (I).

## Incoming orders & acceptance

- Order ring states: `new_order_ringtone` (new order), `an_order_just_got_cancelled` (cancellation audio), `prep_delayed_ringtone` (delay alert), `bolt_order_ringtone` (Bolt channel distinct sound) *(O)*.
- **Multi-outlet acceptance** on-boarding intro assets (`multioutletacceptanceintro`) — partner can accept orders across several outlets *(O)*.
- Accept/reject semantics mirrored in Faltu docs; live acceptance criteria *(U)*.
- Floating order bubble + dedicated cancel audio → aggressive on-screen/on-audio escalation of pending decisions *(O)*.

## Kitchen execution & hand-off

- **`orderviewcomponents`** package includes `handover timer / handovercompleted` components and **`mfr confirmation popup`** ⇒ explicit handover timer + a confirmation step; exact meaning of MFR *(U)* — likely merchant-side fulfilment checkpoint.
- Prep delay alert path exists as audio + (I) alarm scheduling (`SCHEDULE_EXACT_ALARM`, `FOREGROUND_SERVICE_SPECIAL_USE`, `SYSTEM_ALERT_WINDOW` overlay alerts for incoming orders above lockscreen) *(O)*.
- Bluetooth peripherals (printer) + `BLUETOOTH_CONNECT/SCAN/ADVERTISE` ⇒ partner-side KOT/receipt printing ecosystems *(I from perms)*.

## Catalog, pricing, promos, ads

- Menu/catalog management inside app: `menu`, `outlet`, `catalog`, `pricing`, `variant`, `tax` tokens in RN bundle *(O)*.
- **Self-serve ads + growth**: `selfserveads`, `businessgrowth_growthrevamp` assets; `campaign` (71 mentions), `sponsored` tokens *(O)*.
- Web growth stories: same asset tree (`stories_businessgrowth_*`) *(O)*.

## Analytics & performance

- `insight` (70 mentions) + `rating` (129) + `review` (99) datapoints; `ratedorders` package with dedicated UI assets *(O)*.
- Full dashboard shapes/metrics *(U)*.

## Settlements & payouts

- `payout` (209 mentions), `invoice` (12), `settle` (6) in bundle ⇒ payouts/invoices are first-class in-app surfaces *(O)*; commission rates/reconciliation logic *(U private)*.

## Support, disputes, incidents

- `chat` package (52), MultiChat in consumer app; ticket flows *(O presence; mechanics U)*.
- Photographic issue submission (`photo` 28) — issue/evidence capture *(I)*.

## Device posture (why these permissions matter)

- Overlay (`SYSTEM_ALERT_WINDOW`), exact alarms, foreground special-use service, mic (`RECORD_AUDIO`/`MODIFY_AUDIO_SETTINGS`), camera, screen-capture detection (`DETECT_SCREEN_CAPTURE` — anti-recording of sensitive order data), bluetooth, phone (call action?), storage.
- ⇒ partner app is a **round the clock alerting device**: always-on alarms + overlay order pops. Direct pattern Faltu can copy for `restaurant-mobile` shell.

## Some things NOT found (bounded, negative but not proof)

- Named staff/permissions module (only multi-outlet tokens).
- Explicit "onboard a brand" flow in-app (may be web-only, vendor-portal).
- Live/prep-time auto-tuner UI strings.
