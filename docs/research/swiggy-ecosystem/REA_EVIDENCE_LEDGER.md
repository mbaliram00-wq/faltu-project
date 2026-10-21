# REA Evidence Ledger

**Status:** Implemented
Every in-artifact observation is anchored here. Evidence IDs are **abbreviated** (`ev_` + 16 hex of the 64-char ID) at capture time. Sources: ADB on user's own device; aapt2/aapt (SDK 36); unzip+strings on bundled JS; public web.

**Retention note (2026-10-21, post-audit):** REA's in-session evidence store did not survive tool-server restart (`get_evidence_bundle → total_retained_records: 0`), so the original full evidence IDs are no longer retrievable. The persistent anchors are the **SHA-256 digests below** — every listed observation is reproducible by replaying the same operation against the same digest.

## Device & package evidence

| Evidence ID | Operation | Value observed | Confidence |
|---|---|---|---|
| ev `638fb7ae…` | `list_adb_devices` | moto g85 5G, serial ZA22347M3M, USB attached | observed |
| ev `b93cc29e…` | `pull_adb_package` in.swiggy.android | base.apk 88,564,781 B, sha256 `65948848806b518b511c4fd34728dcdff30720937607ef5bc507d6f725f11432` | observed |
| ev `1a2c7752…` | `pull_adb_package` in.swiggy.partnerapp | base.apk 58,707,772 B, sha256 `f093392fa805241bab704a9479470adb726572c2cf47474176519fc5f84c304a` | observed |
| ev `e2ce8c5f…` | `pull_adb_package` in.swiggy.deliveryapp | base.apk 72,405,133 B, sha256 `64900080e3060896e113c23c8959ae2b4c412abd54ce26847bbcc3a4296fa248` | observed |
| ev `d6e13b2f…` | `pull_adb_package` com.swiggy.swiggyvendorapp | base.apk 46,837,774 B, sha256 `2ea81b7e06934c4233a4e4489a8001d43d4e3f929f459fd234fe3692a733ded2` | observed |
| (CLI) | `resolve_adb_packages` ×9 | exact package inventory incl. 4 Swiggy ids, `app.faltu.delivery` present | observed |

## Key in-artifact observations (all sha256-anchored to the APKs above)

1. **Consumer**: custom schemes `swiggy`, `swiggyirctc` (host `irctchome`), `swiggydiners`, `swiggygeneric`; App Link `www.swiggy.com` with `/menu/.*`; PSP return schemes `upi://pay|mandate|.*`, `juspay://pay`, `credpay://checkout`, `nb://pay`; 117 activities incl. `AddressActivityV5`, `domcombinedinventory.ui.CombinedInventoryActivity`, `ImReelsActivity`, `ShoppingListV2Activity`, `InstamartPrintComposeHostActivity`, `IrctcActivity`, `DineoutScenesActivity`, `PayBillDineoutActivity`, `dosplitbill.ContactPickerActivity`, `ForceUpdateActivity`, `LoginLimitErrorActivity`, `ScratchCardsActivity`, `UserPhoneNumberConsentActivity`.
2. **DLS assets**: `dls_ck_ic_one_blck_accounts.webp`, `dls_ck_one_blck_badge*.webp`, `dls_ck_one_blck_express_*`, `gradient_scenes_*`, `ic_bolt*.xml`, `ic_instamart_brand.xml`, site string `https://instamart.in`.
3. **Partner**: label “Swiggy Partner”; 28 activities; HyperKyc/HyperSnap; Spyne foodsdk (`SignupSDKActivity`, `FoodShootPortraitActivity`, `ProcessedImages/Reshoot/DraftSku`); HotUpdater; RN Dev Menu; ringtones `new_order_ringtone.mp3`, `bolt_order_ringtone.mp3`, `prep_delayed_ringtone.mp3`, `an_order_just_got_cancelled.mp3`; asset trees `orderviewcomponents/handovertimer/handovercompleted`, `mfrconfirmationpopup`, `ratedorders`, `businessgrowth_growthrevamp/selfserveads`, `multioutletacceptanceintro`; MoEngage; Branch app.link + onelink.me; overlay + exact-alarm perms.
4. **Delivery**: label “Swiggy Delivery”; 82 activities; background location + FGS location; HyperKyc/HyperSnap; **Cashfree PG** activities; KnowNuggets (`AttendanceCamera`, `AttendanceGeoMap`, `EditShiftAttendance`); CropImageActivity; Firebase GenericIdp/Recaptcha; schemes `swiggydelivery://`, `swiggyfooddelivery://`, host `ride.swiggy.com`, plus legacy host `www.superdeapp.com`.
5. **IM Retails Tasks**: label “IM Retails Tasks”; 86 activities; KnowNuggets attendance/geo/availability/shift-edit/barcode(2 impls)/course/form/chat/announcement/blocking-nugget; resources `app_assets_images_inwarding_scan_image.webp`, `package_box.webp`, picker-QC set (`pickup_camera/capture_clearly/care_expiry/expiry_date/care_quantity/special_sku`), `picker_earnings_money_bag.webp`; `rect_audit_form`, `issue_audit_form_response`; Firebase auth.
6. **RN bundle keyword census** (unzip+strings): partner counts outlet 313, menu 213, payout 209, prep 142, rating 129, review 99, campaign 71, insight 70, chat 52, photo 28, voice 23, invoice 12, batch 11, catalog/pricing/sponsored/tracker/settle/safety present; vendors: pick 216, pack 142, cycle 44, variant/tax/dispatch 41, damage 38, inwarding 36, expiry 27, short 26, inventory 26, handover 17, audit 14, shift/badge 13, leave 12, staging/replenish 10, catalog 9, rejection 3, shrink 2, substitut 1.

## Public web references (verified, dated)

- swiggy.com/corporate/press-release — Bolt launch; One BLCK Dec 11 2024 (+ hosted PDF); Pyng launch.
- medianama / inc42 — SNACC shutdown Feb 2026; Pyng closure announcements (Oct 2025).
- Moneycontrol/ET — Minis shutdown by Aug 10 2025; Instamart standalone app go-live; Maxxsaver feature launch 2025.
- Livemint/TechCrunch/BusinessStandard — Bolt scale numbers (400→500→700 cities).
- India Today — Genie suspension May 6 2025.
- IRCTC eCatering official site — Swiggy as authorized aggregator; swiggy.com/order-food-online-in-train.
- Reuters + retail-insight-network — Lynk acquisition Jul 2023; Udaan–Lynk divestiture reports 2025.
- App Store / Play listings — store copy, Ids (`in.swiggy.android`, App Store `id989540920`, `in.swiggy.android.instamart`).

## Confidence discipline

- Every observed artifact claim is reproducible with the recorded digests on a fresh device pull.
- Wherever a bundle token was mined from `strings`, it's treated as presence-only, not semantics: lowercase keyword counts are directional.
- No negative claim is stronger than "not found within these bounds":
  - no separate Instamart rider package found;
  - no separate picker/packer/manager store-app packages found;
  - exact meanings of MFR, SuperdeApp host, Instamart consumer "Print" feature remain Unknown.
