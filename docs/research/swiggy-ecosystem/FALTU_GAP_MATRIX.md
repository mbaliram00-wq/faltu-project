# Faltu Gap Matrix

**Status:** Historical — point-in-time matrix (2026-10-21). Code wins over this file.
Comparison of Swiggy evidence vs **actual Faltu repository state** (audit session `ses_ea326dbd6ffe68NwEQTTi0Pc9L`, 2026-10-21; monorepo checked directly — 23 module packages, 40 Prisma models, order state machine, mounts in `apps/backend/monolith/src/server.ts`).

> **Do not build from this file.** Rows 1–4 / 13 / 15–16 of its recommendations were already
> implemented by the time this snapshot was finalized — per-holder SOFT holds
> (`schema.prisma` `StockSlot.holderKey`), the PSP production boot throw
> (`payment/src/psp-env.ts`), the `Refund` ledger (ADR-045), the dispatch watchdog, and the
> support-gated refunds (case `SUPPORT_CASE_TRANSITIONS`). The absence of Prisma enums on
> `Order.status` was reviewed and deliberately skipped: every status writer goes through the
> TS state machine; adding enums changed no behavior anyone could produce. Rows stand as the
> 2026-10-21 evidence map only. Live truth: [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md).

Columns: Capability · Swiggy evidence · Current Faltu state · Gap · Business impact · Complexity · Recommendation.

| Capability | Swiggy evidence | Current Faltu state | Gap | Business impact | Complexity | Recommendation |
|---|---|---|---|---|---|---|
| Order status integrity | ForceUpdate/login-limit/name-gated UI states everywhere; partner “cancelled” audio state | TS state machine real (`packages/modules/order/src/state-machine.ts`), **but `Order.status` is a free `String`**; no Prisma enum/check; DB can hold invalid statuses | Doc-level contract only | A bad status can break dispatch/refund joins silently | Low | DB enum/CHECK + migration; SM stays TS source of truth (P0) |
| Cart hold concurrency | IM store-side `short`/`damage`/`rejection` handling proves live stock pressure; Antara-style combined inventory implies shared stock | `StockSlot` hard-reserve uses conditional `updateMany` in `$transaction` (good), **but SOFT holds are keyed `@@unique([storeId,productId,status])` — one row per product/state → two concurrent carts collide** | Real correctness bug in rush hours | Oversell/hold-loss during checkout storms | Med | Per-customer hold rows or hold-token design + race test (P0) |
| Payment integrity | Big-app payment surface = orchestration rails (UPI mandate/Juspay/Cred/NB) with fail-loud returns | Razorpay real w/ **mandatory HMAC webhook** when configured; **mock PSP is the default when creds absent**; `ProcessedWebhook` exists | Prod could run mock PSP; webhook replay path untested | Silent unpaid deliveries | Low–Med | Refuse checkout in prod without real PSP; replay-test webhook idempotency (P0) |
| Refunds & reconciliation | `payout` (209) + `settle` tokens; discrepancy surfaces | Refund engine real (`refund-engine.ts`, retry counter, auto-settle flag) **but no `Refund` row** — state lives on `Payment` only | Refund history/ledger not queryable | Disputes/finance audits painful | Med | `Refund` model + ledger report (P1) |
| Payment rails breadth | UPI mandate, Cred, Juspay, NB, wallets, COD *(D)* | Razorpay (+mock), COD support impl-basis | Breadth gap (COD/more rails) if market needs | Checkout drop-off at scale | Med | Add COD-first, rails behind feature flag (P2) |
| Dispatch/batching | Internals *(U)* — only offer/alarm surfaces visible | Real: H3 res-9, weighted matching, **Hungarian batch solver**, offers collector, surge, escalation | Likely ahead of the reference bar documented publicly | — | — | Keep; add stuck-assignment watchdog + failure-injection tests (P1) |
| Partner alert posture | Exact alarms, overlay alerts, per-state ringtones (`new_order`, `bolt_order`, `prep_delayed`, `order_cancelled`) | `restaurant-web` + restaurant-mobile shells thin; no in-app ordering posture described | Restaurant may miss orders without foreground app | Lost night orders; late preps | Med | New-order alarm channel + overlay/fullscreen wake (P1), FCM high-priority |
| Menu photography/quality | Spyne AI foodsdk with drafts/reshoot | images module uploads generic webp | AI-guided shoots absent | Catalog UX quality | Med | Accept supplier photo aspect-ratio gate first; AI guidance optional (P3) |
| Dark-store scan-first ops | IM Retails Tasks: barcode at inwarding/pick/QC; photo QC (expiry/qty/special SKU); audit forms; attendance geo | `picker-web` thin; `InventoryAdjustment`, `Picklist`, `InboundReceipt` models exist; **no barcode/scan/photo-QC integration** | Operational error-rate gap | Miss-picks & expired items delivered | Med–High | Scan-verified pick confirm + expiry/qty photo QC behind feature flag (P1→P2) |
| Staff attendance/shift gating | KnowNuggets attendance camera+geo gates work | `Staff`, `LeaveSchedule` models exist; no attendance state machine in screens | Unverified presence before work | Shift fraud/no-show | Low–Med | Attendance check-in record feeding pick assignment (P2) |
| POD & delivery proof | CropImageActivity standard for photo proof | `DeliveryProof` model exists; no capture standard | Consistency of evidence | Dispute defense weaker | Low | Photo capture spec + crop guide in rider app (P2) |
| Rider app reliability | bg-location FGS, offline-tolerant flows *(I)*; FoRground service perms | delivery mobile app is a 3.4k-line Expo shell; `map-match` fail-open seam | GPS drop/FGS kill handling unproven | Shift lost-time | Med | Background-location task + reconnect sync tests (P2) |
| Rider safety | KnowNuggets hotline form + community chat | support module small; no hotline/incident flow for riders | Missing rider-support surface | Incident response gap | Low | Hotline/case flow with priority flag (P2) |
| Support/disputes | MultiChat expansions; `chat`(52) tokens partner-side | `support` module cases exist; no case-state SLAs | Slow resolution | Refund churn/abuse leak | Med | Case state machine + SLA counters (P2) |
| Consent/privacy surfaces | `UserPhoneNumberConsentActivity`, `DataShareActivity` | compliance module focuses on welfare/DPDP-not-consent surfaces | No user-facing consent states | Compliance risk | Low–Med | Consent ledger row + settings surface (P2) |
| Membership/offers economics | One/One BLCK tier matrix; auto-enrolled Maxxsaver behavior *(D)* | config module promos + city serviceability real; no tier/membership engine | Loyalty economics absent | Retention lever missing | High | Explicitly out of scope until core is green (P3) |
| Content commerce | `ImReelsActivity` in-app reels | absent | — | — | — | Out of scope (P3, skip unless mandated) |
| Ads/self-serve | `selfserveads` + `campaign` + sponsored tokens | `ads` module (sponsored ranking) + monolith mount exists | Partner-facing ads UI absent | Revenue lever | Med (UI) | Keep module; add partner self-serve screen (P3) |
| Testing| CI expectations implied by 4-app parallel release cadence | 60 module tests + 142 app tests, 3 integration suites, floor lines=40 | No E2E journeys; no failure-injection (races, webhook storms) | Regressions land silently | Med | See [E2E_TEST_PLAN.md](E2E_TEST_PLAN.md) (P1) |
| Doc-vs-code drift | n/a | `IMPLEMENTATION_STATUS.md` claims `apps/backend/temporal-worker`; **absent on disk**; AGENTS.md says 20 modules vs actual 23 | Docs lie | Agent/partner onboarding confusion; CI can't catch doc drift | Low | Fix docs + extend `pnpm check:docs` (P2) |
| i18n/accessibility | Localized string tables across 4 apps *(O, bounded)* | unmeasured | unmeasured | Adoption barrier | Med | Priority after core flows (P2) |

Grounded in repository facts: `StockSlot`, `Picklist`, `InventoryAdjustment`, `ReplenishmentRequest`, `InboundReceipt`, `DeliveryProof`, `ProcessedWebhook`, `PayoutSettlement`, `SupportCase*`, `ModerationRule`, `DeviceToken`/`NotificationPreference`, `AdCampaign` models all exist; `mock-psp.ts` default; state machine only in TS; SOFT-hold uniqueness smell at `packages/modules/inventory/src/service.ts`.
