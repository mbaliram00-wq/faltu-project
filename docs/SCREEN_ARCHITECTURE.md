# Screen Architecture Map

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


Cross-app navigation hierarchy, deep-link registry, and route ownership for all 10 apps + ad-platform.

---

## Navigation Patterns

| App | Pattern | Tabs |
|-----|---------|------|
| **buyer-app** | Bottom tabs + native stack | Home, Cart, Orders, Profile |
| **delivery-app** | Native stack (no tabs) | — |
| **picker-packer-app** | Bottom tabs (picker/packer role split) | Incoming, Queue, Status |
| **kitchen-app** | Native stack (single-queue focus) | — |
| **support-agent-app** | Bottom tabs + native stack | Queue, Performance, KB |
| **manager-app** | Bottom tabs + native stack | Dashboard, Team, Finance, Incidents |
| **admin-app** | Bottom tabs + native stack + split pane (tablet) | Dashboard, EagleEye, Dispatch, Analytics |
| **partner-app** | Bottom tabs + native stack + store selector | Dashboard, Orders, Menu, Settlements |
| **rider-onboarding-app** | Linear wizard (no back-skip) | — |
| **supplier-app** | Bottom tabs + native stack | Dashboard, Inventory, Orders, Settlements |
| **ad-platform** | Bottom tabs + native stack | Campaigns, Analytics, Billing, BrandShelf |

### Auth Gate

All apps (except rider-onboarding-app onboarding screens) wrap screen trees in an auth gate:

```
App → AuthGate → [Unauthenticated → Login/OTP] | [Authenticated → MainNavigator]
```

The auth gate is the first screen. Once authenticated, the user never returns to it unless the session expires.

---

## Route Registry

All routes are `PascalCase` strings used with `react-navigation` native stack + tab navigators.

### buyer-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Home` | Tab root | Store grid, search bar, current location |
| `Store/{storeId}` | Stack | Store catalog, categories, product grid |
| `Product/{productId}` | Stack | PDP, images, add-to-cart |
| `Cart` | Tab root | Cart items, quantity controls, promo code |
| `Checkout` | Stack | Address, payment selection, order review |
| `Order/{orderId}` | Stack | Live tracking, ETA, rider info |
| `Orders` | Tab root | Order history, reorder |
| `Profile` | Tab root | Settings, addresses, preferences |

### delivery-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Home` | Stack root | Status toggle, earnings summary, offer listener |
| `Offer/{orderId}` | Modal | Dispatch offer with 30s countdown |
| `Navigate` | Stack | Turn-by-turn to store or customer |
| `Pickup/{orderId}` | Stack | Pickup confirmation, QR scan |
| `Deliver/{orderId}` | Stack | Delivery confirmation, proof photo |
| `Earnings` | Stack | Earnings breakdown, daily/weekly |
| `Profile` | Stack | Settings, documents, bank info |

### picker-packer-app

#### Picker Tab

| Route | Type | Navigates To |
|-------|------|-------------|
| `Incoming` | Tab root | Incoming order cards, accept/reject |
| `Picklist/{orderId}` | Stack | Item-level pick list with aisle order |
| `Batch` | Stack | Batch picking overview |
| `Inventory` | Stack | Stock check, shortage report |
| `Status` | Tab root | Shift start/end, break |

#### Packer Tab

| Route | Type | Navigates To |
|-------|------|-------------|
| `PackingQueue` | Tab root | Queued orders for packing |
| `Pack/{orderId}` | Stack | Verification station, weight check |
| `QC/{orderId}` | Stack | Quality checklist, bag seal |
| `Handoff` | Stack | QR handoff to rider |
| `Status` | Tab root | Shift start/end, break |

### kitchen-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Queue` | Stack root | Unified order feed, WebSocket live |
| `Station/{stationId}` | Stack | Station-specific order queue |
| `Order/{orderId}` | Stack | Order detail, line items, timers |
| `Prep/{itemId}` | Stack | Prep guide, allergen flags |
| `BrandTagging` | Stack | Multi-brand assignment per order |
| `Status` | Stack | Shift start/end, break |

### support-agent-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Queue` | Tab root | Ticket list, priority sort |
| `Ticket/{ticketId}` | Stack | Conversation thread, timeline |
| `OrderLookup` | Stack | Search orders by ID/phone |
| `User/{userId}` | Stack | User profile, order history, flags |
| `Refund/{ticketId}` | Stack | Refund amount, reason, approve |
| `Escalate/{ticketId}` | Stack | Escalation reason, assignee |
| `KB` | Tab root | Knowledge base search, templates |
| `Performance` | Tab root | KPI cards, SLA adherence |

### manager-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Dashboard` | Tab root | Store KPIs, alerts, quick actions |
| `MultiStore` | Stack | Multi-store rollup, drill-down |
| `Team` | Tab root | Staff list, schedules, attendance |
| `Schedule` | Stack | Shift editor, publish |
| `Inventory` | Stack | Stock oversight, cycle count |
| `Finance` | Tab root | P&L, cost breakdown, exports |
| `Tickets` | Stack | Escalated tickets from support |
| `Incidents` | Tab root | Incident log, P0 modal |

### admin-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Dashboard` | Tab root | Live system-wide KPIs |
| `EagleEye` | Tab root | Fleet map, rider positions |
| `Dispatch` | Stack | Unassigned orders, manual assign |
| `Orders` | Stack | Order search, detail view |
| `Fraud` | Stack | Flagged transactions, review/resolve |
| `Config` | Stack | System config editor, feature flags |
| `Analytics` | Tab root | Business intelligence dashboards |

### partner-app

> **Status: Partial — dark-store ops console.** Shipped `dark-store-web`/`dark-store-mobile` surface store
> ops (Orders, Dispatch, Inventory, Supply, Statements, Notifications, Profile), not a restaurant
> menu OS. Menu/Modifiers/Promotions/Staff rows below are **Planned**, not live.

| Route | Type | Navigates To |
|-------|------|-------------|
| `Dashboard` | Tab root | Sales KPIs, quick actions |
| `Orders` | Tab root | Incoming orders, accept/reject |
| `Menu` *(Planned)* | Tab root | Catalog management, items, categories |
| `Sales` *(Planned)* | Stack | Sales reports, period filter |
| `Settlements` | Tab root | Payout history, disputes |
| `Profile` | Tab root | Settings, store info, documents |

### rider-onboarding-app

**Status: Planned only — no app directory or runtime screens currently exist.** The route names below are design placeholders, not a shipped or approved KYC flow.

| Route | Type | Navigates To |
|-------|------|-------------|
| `Welcome` | Stack root | Language selection, intro |
| `VerifyPhone` | Stack | OTP verification (phone ownership only) |
| `Documents` | Stack | Evidence types approved by the legal/operations policy matrix |
| `Liveness` | Optional stack | Only if necessity, provider, consent, retention and security are separately approved |
| `Training` | Stack | Training content (curriculum and completion rules pending operations) |
| `BackgroundCheck` | Optional stack | Only if legally justified and an approved provider/process exists |
| `BankInfo` | Stack | Payout destination workflow, governed by separate Finance/security requirements |
| `Review` | Stack | Application summary, consent and submit |
| `Status` | Stack | Application status after submission |

The final route order, required/optional steps, back-navigation rules and document checklist are not yet approved. Do not assume Aadhaar, driving licence, RC, bank documents, face/liveness or background checks are mandatory based on this design map. OTP proves phone ownership only; it does not approve the rider or grant dispatch eligibility.

### Cross-App Transition

**Planned only; not an implemented auth contract.** Do not issue a dispatch-capable rider JWT or embed a bearer token in a deep link merely because the onboarding screen displays approval. A reviewed server-side provisioning/eligibility transaction, short-lived handoff mechanism, session audience/scope and migration plan must exist first.

### supplier-app

| Route | Type | Navigates To |
|-------|------|-------------|
| `Dashboard` | Tab root | Supply orders, KPI cards |
| `Inventory` | Tab root | Product listings, stock updates |
| `Orders` | Tab root | Supply orders, fulfillment |
| `Order/{orderId}` | Stack | Order detail, timeline |
| `Pricing` | Stack | Price management, bulk update |
| `Settlements` | Tab root | Payout history, disputes |
| `Profile` | Tab root | Settings, delivery windows |

### ad-platform

| Route | Type | Navigates To |
|-------|------|-------------|
| `Dashboard` | Tab root | Campaign ROAS, spend overview |
| `Campaigns` | Tab root | Campaign list, create, pause |
| `Campaigns/new` | Stack | Campaign builder form |
| `Analytics` | Tab root | Charts, exports, filters |
| `Billing` | Tab root | Invoices, payment history |
| `BrandShelf` | Tab root | Shelf product management |
| `Inventory` | Stack | Ad slot availability |
| `Settings` | Tab root | Profile, notification prefs |

---

## Deep Link Registry

Deep links enable cross-app navigation (e.g. push notification from delivery-app opens buyer-app order tracking).

| URI Scheme | Target App | Example |
|------------|-----------|---------|
| `faltu://order/{orderId}` | buyer-app | `faltu://order/ord_abc123` → Order Tracking |
| `faltu://store/{storeId}` | buyer-app | `faltu://store/store_456` → Store Catalog |
| `faltu://offer/{orderId}` | delivery-app | `faltu://offer/ord_abc123` → Dispatch Offer |
| `faltu://ticket/{ticketId}` | support-agent-app | `faltu://ticket/tkt_789` → Ticket Detail |
| `faltu://dispatch/{orderId}` | admin-app | `faltu://dispatch/ord_abc123` → Dispatch Control |
| `faltu://onboarding` | rider-onboarding-app | `faltu://onboarding` → Welcome Screen |
| `faltu://onboard-complete?token={jwt}` | delivery-app | Onboarding handoff — validates token via BFF, skips login |
| N/A | partner-app | N/A — in-app-only experience, no deep links |
| N/A | picker-packer-app | N/A — in-app-only experience, no deep links |
| N/A | kitchen-app | N/A — in-app-only experience, no deep links |
| N/A | manager-app | N/A — in-app-only experience, no deep links |
| N/A | supplier-app | N/A — in-app-only experience, no deep links |

### Universal Link Equivalents

| Domain Pattern | Target |
|----------------|--------|
| `https://faltu.app/o/{orderId}` | buyer-app order tracking |
| `https://faltu.app/s/{storeId}` | buyer-app store catalog |
| `https://partner.faltu.app/o/{orderId}` | partner-app order detail |

### Deep Link Resolution

```
Incoming URL → AppDelegate/onOpenURL → DeepLinkHandler (per app)
                                     → normalize scheme/domain
                                     → navigate to route with params
                                     → fallback: open app store if app not installed
```

All deep links pass through the app's `DeepLinkHandler` which resolves the route and params, then calls
`navigation.navigate()`. If the user is not authenticated, the link is queued and resolved after auth.

---

## Cross-App Navigation Flows

### Push Notification → Target Screen

```
Push received → OS notification tap → DeepLinkHandler → AuthGate check
                                                      → [if authed] navigate to route
                                                      → [if not] queue link, auth success → resolve
```

### App Switching (buyer → partner)

- No in-app cross-navigation. Each app is a separate binary.
- Deep links and push notifications are the only cross-app entry points.

### Share Sheet

| Content | Source App | Deep Link |
|---------|-----------|-----------|
| Product | buyer-app | `faltu://store/{storeId}?product={productId}` |
| Order tracking | buyer-app | `faltu://order/{orderId}` |
| Store | partner-app | `faltu://store/{storeId}` |

---

## Navigation Rules

1. **Root screens only** — every tab navigator root is a stack navigator with `headerShown: false`.
2. **No nested tab navigators** — a screen is either tab-root or stack-pushed. Never tabs inside tabs.
3. **Modals for interruptions** — dialogs, sheets, and confirmation screens use `presentation: 'modal'`.
4. **Deep links are queued pre-auth** — queued in `AsyncStorage`, resolved after `AuthGate` passes.
5. **Back gesture always enabled** — except rider-onboarding-app linear wizard (back is allowed, but forward-only for
   flow integrity).
6. **Screen tracking** — every `navigation.navigate` fires `analytics.screen()` with route name and source.
