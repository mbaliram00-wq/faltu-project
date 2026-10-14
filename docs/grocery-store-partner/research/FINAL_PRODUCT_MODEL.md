# Final product model

**Status:** Partial
**Date:** 2026-10-07
**Claim level:** provisional. Not world-class.

## What this product is

Faltu Grocery Store Partner is the grocery-store operating system for one facility and, for an owner, a list of facilities.

It is not a manager-only console. That classification is revoked. It came from today's API shape, not from the job.

It is not six apps. Indian dark stores use one shared low-end Android. Six installs fail that constraint.

It is not one tab bar that rewrites itself when the passcode changes. The UX judge rejected that. A dual-role person mid-pick must not relearn navigation to finish the bag.

## What it is for

Turn an accepted order into a bag a rider can take, and keep the shelf count honest enough that the next order is not a lie.

Secondary jobs (owner health, catalog, replenishment, intake pause) exist. They do not sit on the pick path.

## Surfaces

Four surfaces. One install. Session chooses the surface. Open work blocks the switch.

| Surface | Who | Job |
|---|---|---|
| Floor | Picker, packer, staff with an assignment | One locked task, then lines |
| Manager | Store manager | What cannot move. Accept or stop intake |
| Inventory | Inventory manager | Count, adjust, replenish, receive. Not a live pick |
| Owner | Owner, multi-store operator | Which store is late or not accepting. Enter one store |

Store staff is not a fifth surface. Staff is a permission: assigned floor tasks only. No money, no catalog, no intake switch. A staff job beyond that is UNKNOWN. Do not invent one.

## Evidence class

| Claim | Class |
|---|---|
| Product must cover owner, manager, inventory, picker, packer, staff, multi-store | REQUIREMENT (product owner, this brief) |
| One shared device, poor network, low-end Android | REQUIREMENT (prior India brief). Not observed in a store |
| Shopify staff roles grant different permissions; a user can hold multiple roles | FACT — [Shopify roles](https://help.shopify.com/en/manual/your-account/staff-accounts/staff-roles) |
| Square shared team passcode does not attribute activity to a person | FACT — Square help 5822 (fetched 2026-10-07) |
| Instacart names a Shopper App for associates. Steps are private | FACT name, UNKNOWN flow — docs.instacart.com |
| Swiggy, Blinkit, Zepto, BigBasket operator UI | UNKNOWN. Public help not found |
| Today's partner app is one JWT console | FACT — `apps/partner-mobile` |

## Not this

POS checkout. Buyer app. Rider navigation. Restaurant KDS. A chart product.
