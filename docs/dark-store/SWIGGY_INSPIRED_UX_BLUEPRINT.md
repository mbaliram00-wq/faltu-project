# Faltu Dark Store — Swiggy-informed UX blueprint

**Date:** 2026-11-18  
**Status:** Implementation blueprint; not a claim that every surface below is shipped  
**Applies to:** `apps/dark-store-web`, `apps/dark-store-mobile`, and the separately owned `apps/picker-mobile`  
**Authority:** `SPEC.md` is the product contract. This document translates observable public Instamart evidence into Faltu-specific design. It does not override live API contracts, role guards, or server truth.

## 1. Executive direction

Build a high-signal grocery operations product around one principle: **make the next safe action obvious, and make uncertain data impossible to mistake for truth.**

Do not copy Swiggy's branding, assets, exact layouts, or proprietary implementation. Use public observations as workflow inspiration only. Faltu's experience must remain recognisably its own: compact, operational, accessible, fast on modest Android devices, and honest about what the current backend knows.

The current draft refinement work on PR #278 already covers substantial foundations: queue prioritisation, stock-write idempotency, stale-read isolation, store-switch safety, capped-result warnings, and read-availability states. This blueprint is the product-level target and a gap checklist, not a request to recreate those changes.

## 2. Evidence ledger: observed, inferred, unknown

### Observed in public Swiggy / Instamart artefacts

The repository's reverse-engineering note `docs/research/swiggy-ecosystem/DARK_STORE_FULFILMENT.md` records these observations from the identified public vendor-app package/build artefacts:

- Role-mixed store task app identity and phone-auth evidence.
- Barcode scanning capability.
- Attendance/shift, training, announcements, forms and async communications surfaces.
- Fulfilment-related tokens and image assets for inwarding, picking, picker QC, packing, staging and dispatch/handover.
- QC image evidence associated with expiry and quantity checks.
- Short/damage/rejection/shrink/expiry vocabulary and picker productivity/earnings assets.

These are observations of artefacts/capabilities, **not proof of the exact screen sequence, current production UI, business rules, or backend architecture**.

### Reasonable product inferences for Faltu

- A scan should identify a specific product or ask the operator to disambiguate; a silent first-match selection is unsafe.
- Product identity, quantity, pack size and location should be visible together at the point of stock work.
- A quality/expiry exception should be captured as structured evidence if and when a supported API exists.
- Shift and role context should be clear before an operator can mutate operational data.
- A task queue should lead with exceptions and the next actionable task rather than a broad, undifferentiated dashboard.

### Unknown — do not present as fact or build without contracts

Exact pick-path optimisation, wave batching, aisle/bin graph, shelf-address schema, receiving/GRN workflow, put-away task model, complete QC submission process, staging/rider-bay model, attendance enforcement and productivity calculation rules remain unverified in the source evidence available to Faltu.

## 3. Faltu actor and surface ownership

| Actor | Owns | Must not own |
|---|---|---|
| Partner / manager / authorised admin | Store availability/intake, store order acceptance where backend policy permits, inventory oversight, dispatch actions, store performance and exceptions | Picker claims, line picked-quantity writes, pack sealing |
| Picker | Claim/lock assigned grocery order; scan/confirm SKU; record picked quantities; reason a short pick; propose supported substitutions | Store-wide stock adjustments, dispatch assignment, financial settlement |
| Packer | Review picker-completed lines; seal only an eligible picker-claimed order | Claiming pick work, changing picked quantities, substitution decisions |
| Rider | Accept/execute delivery and handover within rider app | Store inventory, pick/pack state |
| Admin/support | Explicitly authorised support, audit and recovery actions | Bypassing canonical order, inventory or payment state |

The JWT role and backend route policy are authoritative. Hiding a button is not authorisation. Where the server cannot express a proposed permission, do not expose a cosmetic control.

## 4. Information architecture

### Dark Store Ops (web + mobile)

Keep the core hierarchy deliberately small:

1. **Home** — operational command centre: attention, current order pulse, inventory risk, store status and compact today metrics.
2. **Orders** — searchable, filterable store order queue; one state-aware primary action per row.
3. **Inventory** — scan/search, availability, low/out signals, restock and physical count supported by current APIs.
4. **Catalog** — browse/search product metadata; keep write controls absent until the product-management UX is separately approved.
5. **More** — dispatch, supply, statements, notifications, profile, preferences and help.

Do not introduce a sixth bottom tab or duplicate a More destination as a quick-action section.

### Faltu Picker

Picker/packer execution remains a distinct floor surface:

- Picker: assigned/claimable queue → locked order → line-level scan/confirm → quantity/short reason → substitution proposal where supported → completion.
- Packer: eligible packed-work queue → picker result review → pack validation → seal/handover.
- Do not mix partner dashboard controls into the pick/pack task flow.

## 5. Ops Home: make the next action obvious

Recommended order:

1. **Identity strip:** store name, selected outlet, role, Open/Closed truth, live/degraded state, last successful sync. Never show a store ID in place of a loaded name.
2. **Action needed:** only the highest-priority exceptions, capped to five rows with a clear “View all” route.
3. **Priority queue:** oldest eligible unaccepted orders first; explicit SLA ageing only when the server supplies a valid threshold.
4. **Live order pulse:** New, Accepted, Picking, Ready, In delivery; counts must be independently queried or explicitly labelled as loaded-window counts.
5. **Inventory risk:** out-of-stock and low-stock counts sourced from current inventory rows. A local threshold must be labelled as a local heuristic, not a server rule.
6. **Today:** orders, gross sales and AOV only when the date range, timezone, read availability and result completeness are known.

Rules:
- Revenue is not the primary hero.
- Never show a failed read as a zero KPI or healthy empty state.
- A 200-row cap means the UI must say the view is capped and older records may be omitted.
- Do not add charts until they answer an operational decision and the backend supplies complete aggregates.
- Empty state should say what is empty and what action is available; distinguish “no work” from “could not load”.

## 6. Order queue and detail

### Queue card anatomy

- Order reference (short display ID with full ID available to assist copy/support).
- Relative age and explicit SLA status, not a noisy fake countdown.
- Item count and concise item preview.
- Buyer reference only where role/contract permits.
- Current human-readable lifecycle label.
- Exception summary (short, substitution, payment/dispatch/read issue).
- Exactly one primary CTA matching the current server state.

### State/action policy

| Canonical server state | Ops surface | Picker/packer surface |
|---|---|---|
| `PAYMENT_CONFIRMED` | Accept only for backend-authorised role | No action |
| `STORE_ACCEPTED` | Show picker ownership/progress read-only | Picker claims/starts according to claim policy |
| `PICKING` | Read-only progress and exception visibility | Assigned picker owns line changes |
| `PACKED` | Open dispatch when permitted | Packer completion is already done |
| Cancelled/terminal | History and audit | Stop task; server releases ownership |

Decline/cancel is destructive: state the consequence, require confirmation, and retain an auditable server event. Do not turn an unavailable/failed order read into “No orders”.

### Detail layout

Use a compact two-column information hierarchy on wide web, single-column on mobile:
- Header: order, lifecycle, age/SLA.
- Items: item name, pack size, ordered quantity, available data and exception reason.
- Timeline: canonical server events, chronological and labelled.
- Handover/dispatch: only fields returned by the corresponding API.
- Actions: one dominant state-appropriate CTA, destructive actions visually separated.
- Audit metadata: actor/time where the API returns it.

Do not render local-only pick progress as server-confirmed completion.

## 7. Inventory: scan-first, but not scan-only

### Primary interaction

1. Focus the scanner/search affordance quickly.
2. Accept camera scan or typed barcode; keep manual name/SKU search as fallback.
3. Resolve barcode against the selected store.
4. Show product name, brand, pack size and barcode so the operator can verify identity.
5. Load authoritative availability separately and label it as unavailable while loading/failing.
6. Expose only permitted operations: restock, or a physical count using the explicit count mode.
7. Confirm quantities before commit; preserve idempotency key for retry after ambiguous failure.
8. After a committed write with failed refresh, say the write was accepted but latest quantity could not be refreshed. Do not ask the operator to repeat an additive write.

### Inventory row

- Product title + pack size; brand/SKU/barcode/location only when returned.
- On hand, available, reserved and consumed, visually distinct.
- Text label plus status colour (Out, Low, In stock, Unavailable).
- One contextual action area.
- Show stock freshness and active search scope.

### Count mode

- Physical count is an absolute count of the explicitly entered lines only.
- Blank lines remain unchanged.
- Reserved units are handled by the server contract.
- Respect the 50-line request cap and continue with the remaining draft.
- Do not call +10/+50 a count; these are additive restock shortcuts.
- Never let a stale/failed inventory read enable count mutation.

### Deferred

Do not add bins, aisles, inventory transfers, receiving/GRN, QC, expiry/damage removal, purchase orders or suggested reorder quantity without authoritative schema and endpoints.

## 8. Picker/packer floor UX

### Picker queue

- Show claim/assignment ownership and the current lock holder where available.
- Explain when an order is unavailable because another picker owns it.
- Sort explicit exceptions and time pressure above routine work.
- A task must not appear claimable while the claim request is in flight.

### Pick line

- Large, thumb-reachable scan/confirm control.
- Product name + pack size + requested quantity.
- Shelf/location and barcode only when supplied; missing means “Location not provided”, never fabricated.
- Picked quantity must be server-backed.
- Duplicate scan must not silently add a second SKU or over-pick.
- Short pick requires a structured reason; partial/zero quantities without a reason remain incomplete.
- Substitution is a proposal requiring the supported customer/manager confirmation path. Never auto-select a substitute.

### Packer queue

- Only picker-claimed, fully resolved orders are eligible.
- Display each line's picked/short decision and outstanding exception.
- Block sealing until every line is fully picked or explicitly resolved as a reasoned short according to the server contract.
- Packer cannot alter pick quantities or make picker-only exception decisions.

## 9. Visual system

Use the shared Faltu design tokens; avoid a separate yellow/black brand palette that conflicts with shared semantics.

- **Canvas:** zinc-tinted neutral background; cards use semantic surface tokens.
- **Primary action:** Faltu's existing primary/teal interactive token.
- **Success:** emerald only for confirmed success/delivered/healthy states.
- **Warning:** amber for ageing/low stock/degraded-but-readable states.
- **Error:** red for unavailable, failed, blocked or destructive states.
- **Typography:** clear hierarchy; 12px minimum for information-bearing captions; tabular numerals for quantities, times and money.
- **Density:** 4px spacing grid; compact operator tables; comfortable row height; avoid chart/hero decoration.
- **Radius:** compact cards and controls; no glass blur or ornamental gradients.
- **Motion:** only communicate state changes; honour `prefers-reduced-motion`.
- **Dark mode:** semantic token variants, not colour inversion; no pure-black void surfaces.
- **Accessibility:** keyboard focus, screen-reader names, 44–48px touch targets, no colour-only status and clear disabled reasons.

## 10. State matrix — required on every data-heavy screen

| State | Required presentation | Mutation policy |
|---|---|---|
| Initial loading | Skeleton shaped like final content; announce busy state | Disable affected actions |
| Empty, successful read | Specific explanation and next useful navigation/action | Allowed only if independent prerequisite reads are current |
| Read failure, no prior snapshot | Clear error and Retry | Disabled |
| Read failure, prior snapshot | “Last confirmed at …” plus degraded banner | Disabled for data-dependent writes |
| Slow request | Keep layout stable; show one in-flight action | Prevent duplicate submit |
| Offline | Explicit offline state; retain read-only snapshot if present | No offline mutation queue |
| Stale response | Ignore response after order/store/query/session identity changes | No stale result may re-enable actions |
| 401/session expiry | Clear credentials and store-scoped state; return to sign-in | All writes disabled |
| 403 | Explain role restriction | Do not disguise as empty |
| 404 barcode | “Barcode not found”; offer typed search | No mutation |
| 5xx/network timeout | Explain temporary failure and retry | No mutation until fresh prerequisite read |
| Successful mutation + failed refresh | Distinguish committed write from refresh failure | Do not repeat additive write |
| Duplicate tap/retry | Serialize and reuse idempotency key for same intent | One effective write |

## 11. Bihar-first operational fit

- Use plain, short English as the default operational copy; keep technical identifiers out of the primary UI.
- Keep a future translation-ready string catalogue for Hindi and Bhojpuri, but do not claim locale support until the critical workflows and persistence are actually verified.
- Make numeric quantities, units and rupee values unambiguous. Prefer familiar pack descriptions returned by the product catalogue.
- Optimise for low/mid-range Android: avoid large animations, map tiles, huge lists and unnecessary image downloads.
- Camera denial, weak connectivity and intermittent mobile data must have a usable typed-search path.

## 12. Performance and reliability budgets

Targets for implementation/measurement (not claims of current performance):

- Cold screen skeleton: render immediately from local shell state; never block on optional reads.
- Search: debounce remote queries and invalidate prior responses; do not fetch the whole catalogue.
- Lists: bounded page/window, stable row keys and no full-screen re-render on websocket bursts.
- Realtime: coalesce bursts, reconcile periodically, display live vs syncing accurately.
- Mutations: serialize per operation, disable duplicate taps, use server idempotency where supported.
- Images: no product imagery required for operator stock rows unless it improves identity enough to justify transfer cost.
- Observability: record request failure class and operation correlation IDs without logging JWTs, OTPs, phone numbers or customer secrets.

Measure p50/p95 on actual low/mid-range devices and constrained mobile data before setting hard budgets.

## 13. Acceptance checklist

### Product and role safety
- [ ] Ops never exposes claim/pick/short/substitution/pack actions.
- [ ] Picker and packer permissions match route guards, not just visibility rules.
- [ ] One state-appropriate primary action per order card.
- [ ] Destructive decline/cancel is explicit and auditable.

### Data truth
- [ ] No failed endpoint is shown as zero or an empty queue.
- [ ] Store switch invalidates every old store/query/scan response.
- [ ] Order progress is server-backed and tied to the visible order.
- [ ] Capped results and partial aggregates are labelled.
- [ ] Missing barcode/shelf/pack metadata remains missing, not guessed.

### Inventory safety
- [ ] Camera scan and typed barcode/search both work.
- [ ] Barcode resolution cannot silently choose an ambiguous product.
- [ ] Count writes require fresh inventory and preserve omitted lines.
- [ ] Count batch respects 50-line limit and retains unsubmitted lines.
- [ ] Additive restock is idempotent across in-process retry.
- [ ] A write-success/read-failure message cannot cause duplicate stock addition.

### UX and accessibility
- [ ] 360px mobile width and wide desktop layout are both usable.
- [ ] Light and dark modes maintain semantic contrast.
- [ ] Keyboard navigation and visible focus work on web.
- [ ] TalkBack labels and 44–48dp targets work on Android.
- [ ] Reduced-motion preference is honoured.
- [ ] Camera permission denial falls back to typed search.

### Verification
- [ ] Focused web unit/regression suite passes.
- [ ] Web TypeScript/Vite production build passes.
- [ ] Mobile typecheck and tests pass.
- [ ] Expo Android export/build passes.
- [ ] Maestro smoke and role-negative flows pass on a physical low/mid-range Android.
- [ ] Offline, timeout, 401, 403, stale request, duplicate retry and store-switch faults are exercised.

## 14. Implementation sequence

1. **P0 — preserve ownership and data truth:** keep current PR #278 role, session, idempotency, stale-response and availability protections intact; obtain executable CI logs.
2. **P1 — visual consistency:** map web and mobile surfaces to shared semantic tokens; remove screen-specific palette drift only after screenshot comparison.
3. **P1 — high-signal queue:** validate attention ranking, order-card metadata, capped-read copy and empty/error/stale states on device.
4. **P1 — scan and stock task ergonomics:** improve scan focus, identity confirmation and count/restock recovery without extending the API.
5. **P2 — picker/packer usability:** improve task-state clarity, large line controls and pack-completion explanation under the existing route contract.
6. **P2 — operational enablement:** attendance, training, QC evidence, receiving and put-away are separate product/API projects; do not fake them in the current console.

**Release rule:** do not mark a branch ready or merge based on authored tests, empty GitHub job-step metadata, or source inspection alone. Require passing exact-head executable checks plus browser and Android device verification.
