# Final role model

**Status:** Partial
**Date:** 2026-10-07

Roles are jobs, not hidden menus on one console.

JWT today: `partner`, `picker`, `packer`, `manager`, `admin`, `support`, `supplier`. No `owner`, `inventory_manager`, or `store_staff`. That is a backend gap (see BACKEND_REQUIREMENTS.md). It does not delete the jobs.

## Jobs

| Role | Trying to do | Must not do |
|---|---|---|
| Picker | Confirm the next line on one locked order. Mark missing. Propose a substitute. Stop | Accept orders, see earnings, edit price, switch store mid-pick |
| Packer | Check a finished pick against the bag. Release to rider | Re-pick the queue, change price, pause the store |
| Store staff | Do the task assigned to them. Nothing else | Anything unassigned |
| Inventory manager | Count a slice, submit for post, receive, see what to replenish | Confirm a live pick. Zero uncounted stock |
| Store manager | See blocked orders. Accept or decline intake. Set store intake when the server will honor it | Walk a pick while also holding the exception queue on the same screen |
| Owner | See which store is late or not accepting. Enter one store when no floor task is open | Operate a pick from the store list |
| Multi-store operator | Same as owner for the store list. Same as the entered store's role after entry | Forget which store is active |

One person may hold two roles (Shopify documents multiple roles per user — FACT). Dual-role rule: finish the open task, then switch identity. Not both queues at once.

## Attribution

Every mutation names a person. Square documents that a shared passcode does not attribute sales, time, or activity (FACT, help 5822). Reject shared passcode.

Switch: mint a new store-scoped token for that person. Revoke the previous token. Block switch while that person has an open pick, pack, or count.

## Admin / support

Existing extra: complete a return. Stays off the floor path. Not a grocery role in this model.
