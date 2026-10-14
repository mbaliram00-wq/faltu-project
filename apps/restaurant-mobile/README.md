# Faltu Restaurant — partner/manager console

**Status:** Partial

Restaurant partner surface (accept/prep/ready + menu + intake). Separate from kitchen staff (`kitchen-mobile`) and grocery partner (`partner-mobile`).

## Run

```bash
pnpm --filter @faltu/restaurant-mobile start
# or: make restaurant-mobile
```

Mint a partner JWT scoped to a **cuisine** store:

```bash
pnpm mint-token partner
```

Paste the JWT on first launch. Stored on device only.

## Screens

- **Home** — store name, Pause/Resume intake, attention KPIs (new / delayed / out of stock), priority card with one CTA, live chips.
- **Orders** — search by id or item, chips (All / Needs action / Preparing / Ready / Done / Delayed), expandable card with modifiers + timeline.
- **Menu** — search, category chips, price edit (integer paisa), add dish, 86, restock.
- **More** — account, live status, theme, sign out.

## Order labels (display-only)

| Screen | Server | CTA |
|---|---|---|
| New | `PAYMENT_CONFIRMED` | Accept → `STORE_ACCEPTED` |
| Accepted | `STORE_ACCEPTED` | Start preparing → `PICKING` |
| Preparing | `PICKING` / `PACKING` | Mark ready → `PACKED` |
| Ready | `PACKED` | none (rider delivers) |
| Handed off | `ASSIGNED` / `PICKED_UP` / `IN_TRANSIT` | none |
| Completed | `DELIVERED` | none |
| Cancelled | `CANCELLED` | none |

Server owns the state machine. `PREPARING` is a label for `PICKING`/`PACKING`, never a new enum value (ADR-002/010).

## Scope notes

- No grocery picker/catalog flows — that is `partner-mobile`.
- No kitchen prep board — that is `kitchen-mobile`.
- No design-tokens JSON, mock scenarios, or web twin in v1.
