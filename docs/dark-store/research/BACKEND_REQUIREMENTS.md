# Backend requirements

**Status:** Partial
**Date:** 2026-10-07

UX is not cut because the API is missing. Each row is a requirement. Implementation of the screen waits on the dependency. Schema notes are facts about today, not a design to copy blindly.

## Floor

UX: one person, one locked order, no second picker on it.
Data: assignment lock, assignee id, expiry.
API: claim task, release task, reject claim if held.
DB: no assignment lock on Order today.
Dependency: pick screen.

UX: line progress the server believes.
Data: per line confirmed qty, unavailable, substitute proposed, substitute confirmed.
API: read/write line state on the order the picker actually receives.
DB: `PicklistItem.picked` exists. Picker order read does not send it. Modules grep found no picklist service. Stub, not a live API.
Dependency: pick progress, pack verify.

UX: scan confirm.
Data: GTIN on the sellable variant, store-scoped.
API: lookup by barcode → one SKU or a disambiguation list. Never a silent first hit.
DB: `Product` has no barcode field.
Dependency: scan. Until then, search+explicit confirm is the only honest path, and it still must not one-tap the wrong SKU.

UX: shelf walk.
Data: aisle/bin per store-SKU.
API: read location with the line.
DB: no location field.
Dependency: location label. Screen ships with "location unknown" only as an empty state, not as a fake map.

UX: missing item releases the hold.
Data: reservation release or an exception flag a manager sees.
API: unavailable → effect on `HARD`/`SOFT`, plus order exception.
DB: stock statuses exist. No unavailable-line event.
Dependency: Missing button.

UX: substitute from customer preference, human confirm.
Data: preference (same brand, pack, price ceiling) and candidate list in stock.
API: propose, confirm. No auto-apply.
DB: `substituteOfProductId` can exist on items. Preference is not on the order read the picker trusts (`substitution.ts`).
Dependency: substitute sheet that claims preference. A constrained in-stock list with confirm may ship before preference exists only if the UI says "no customer preference on file".

UX: rider waiting sorts the manager list.
Data: server field.
API: read it.
DB: not on the partner order payload as a sort key.
Dependency: that sort. Do not fake it.

## Inventory

UX: cycle count, uncounted unchanged, reserved excluded, counter submits, other permission posts.
Data: count session, lines, expected available, counted qty, status draft/submitted/posted.
API: create session, add line, submit, post.
DB: none.
Dependency: count UI. Do not post from +10/+50 and call it a count.

UX: adjustment with actor and reason.
Data: delta, reason enum, actor id.
API: adjust. Audit row.
DB: restock exists as a blunt add. No reason.
Dependency: adjust screen.

UX: damage, expiry as events, not locations.
Data: reason + qty removed from available.
API: same adjust endpoint.
Dependency: those reasons.

UX: replenish suggestion only when velocity and lead time exist.
Data: both fields or no number.
API: read suggestion.
DB: neither field found.
Dependency: any recommended qty. List of low/out can ship from available alone, labeled as low, not as a buy qty.

UX: purchase order and receive.
Data: PO lines, expected, received.
API: create PO, receive against it, audit.
DB: supply orders exist for supplier statements. Not a store receive session. Confirm before reusing that model. Do not assume it fits.
Dependency: receive UI.

UX: inter-store transfer.
Data: origin, destination, qty, state draft/in-transit/received.
API: create (not on floor), receive.
DB: none on StockSlot.
Dependency: transfer UI.

## Store and session

UX: Busy and Paused change whether new orders arrive.
Data: intake mode the checkout path reads.
API: set mode. `isOpen=false` already forces `openNow=false`. That is Closed, not Busy.
DB: `Store.isOpen` boolean only.
Dependency: Busy/Paused controls. Until then, only Open/Closed from `isOpen` + hours.

UX: attributed session, no shared passcode.
Data: person id on every mutation.
API: mint store-scoped token, revoke previous.
DB: `User.role` is one string. Multi-role is a gap. Shopify allows multiple roles per user (FACT, their docs). We need a join or a set, not a second app.
Dependency: session switch.

UX: store switch.
Data: stores this person may enter.
API: list, then mint token for chosen store. Reject if open task.
DB: one `storeId` claim. `User.stores` is partner payout ownership, not an operator grant.
Dependency: owner list and switch.

UX: owner, inventory manager, store staff.
Data: those permissions.
API: authorize per surface.
DB: roles not in the mint list.
Dependency: those surfaces. Do not overload `partner` and pretend it is all four.

## Explicit non-requirements

AI model. Voice pick. Offline mutation log. New order enum for rider-arriving. Full-count that zeros omissions.
