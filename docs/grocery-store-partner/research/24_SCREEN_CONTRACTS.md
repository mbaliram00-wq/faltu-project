# 24 — Screen contracts

**Status:** Partial

Contracts below are the pre-waiver inventory. Shipped since: order detail pick/pack/replace, stock server search, locale switch. Still not contracted: scan, shelf, pack bench, handover OTP, catalog editor, copilot, multi-store switcher.

Shared: ROLE = whoever holds store-scoped JWT. LOCALE = en. ANALYTICS = none (no event bus in this app). E2E = none. OFFLINE = actions fail, toast. A11Y = labels listed in doc 20, not certified.

### Sign-in

SCREEN: Sign-in
PURPOSE: attach a partner JWT
ENTRY: no token after boot
EXIT: token saved
PRIMARY_CTA: Sign in
SECONDARY_CTA: none
DATA: token draft
PERMISSIONS: none
STATES: empty, error toast
ERRORS: empty token warning
PERFORMANCE_RISK: none

### Home

SCREEN: Home
PURPOSE: accept new orders, see today counts, jump to stock trouble
ENTRY: tab Home
EXIT: Orders (filtered), Stock via copy only
PRIMARY_CTA: Accept
SECONDARY_CTA: Auto-assign, Review to accept
DATA: orders, summary, stock alerts, store.slaMinutes
PERMISSIONS: partner
STATES: empty caught-up, loading via pull, SLA breach border
ERRORS: load toast
PERFORMANCE_RISK: summary over full order array

### Orders

SCREEN: Orders
PURPOSE: find an order, open detail
ENTRY: tab or Home overflow
EXIT: detail
PRIMARY_CTA: open row
SECONDARY_CTA: status filter, search
DATA: orders
STATES: empty, filtered empty, loading skeleton
PERFORMANCE_RISK: FlatList of all store orders

### Order detail

SCREEN: Order detail
PURPOSE: timeline, decline, return complete
ENTRY: row
EXIT: back
PRIMARY_CTA: Decline if declinable; Complete return if admin/support + RETURN_REQUESTED
DATA: order, timeline
ERRORS: timeline fail still opens shell (`run` toasts)
PERFORMANCE_RISK: low

### Stock

SCREEN: Stock
PURPOSE: see qty, bump stock
ENTRY: tab
PRIMARY_CTA: +10 / +50
DATA: products, inventory
STATES: empty "Check catalog on partner web"
ERRORS: restock toast
PERFORMANCE_RISK: full catalog in memory. P0 at 5–10k SKUs
OFFLINE: must not restock

### Earnings

SCREEN: Earnings
PURPOSE: supplier statements
ENTRY: tab
PRIMARY_CTA: none
STATES: list or "Not available"
PERMISSIONS: API may 404

### Dispatch / Supply / Alerts / Profile

SCREEN: More children
PURPOSE: assign riders; view supply; read alerts; theme and sign out
ENTRY: More
PRIMARY_CTA: Offer, Dispatch, Auto-assign; Mark read; Sign out
SECONDARY_CTA: theme toggle
STATES: supply/earnings unavailable empty
PERMISSIONS: same JWT. Dispatch APIs catch to empty arrays on load

Contracts not approved for implementation changes. They document what exists so a later UI pass cannot silently add scan.
