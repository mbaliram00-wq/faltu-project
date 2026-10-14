# Final screen contracts

**Status:** Partial
**Date:** 2026-10-07

Contracts for the provisional inventory. Empty fields mean blocked, not optional polish.

Shared rules: paisa integers, store name in header, person name in header, mutate actions disabled when offline or when last load failed, status never color-only, touch target ≥44dp, TalkBack label on the primary control, strings from a catalog (en, hi, bho) before those locales ship. Maithili and Urdu are not in v1 of the catalogs.

## S2 Floor task

ROLE: picker, or staff if assigned.
PURPOSE: show the one locked order.
ENTRY: sign-in or resume.
EXIT: line, or release lock.
PRIMARY_CTA: open next unconfirmed line.
SECONDARY_CTA: none on this screen.
DATA: lock, order id, line count from server, age.
PERMISSIONS: assignee only.
STATES: loading, empty (no lock), error, stale.
ERRORS: lock lost, 401, version conflict.
OFFLINE: show last order read-only, CTA disabled.
ACCESSIBILITY: one heading, CTA labeled with order id suffix and line count.
LOCALIZATION: status via server label map, not a second map.
ANALYTICS: `floor:task_open` when a pipeline exists. Not a blocker.
E2E: claim, second user cannot claim, release.
PERFORMANCE_RISK: none if the payload is one order.

## S3 Line

ROLE: picker.
PURPOSE: confirm one line.
ENTRY: S2.
EXIT: next line or S2 when done.
PRIMARY_CTA: confirm needed qty.
SECONDARY_CTA: missing, substitute.
DATA: name, pack, unit, need, on-hand, location or unknown, GTIN if any.
PERMISSIONS: assignee.
STATES: ok, short, no location, no barcode.
ERRORS: lookup returned ≠ this SKU. Hard stop.
OFFLINE: CTA disabled.
ACCESSIBILITY: label includes need, picked-if-server, on-hand. Not color alone.
LOCALIZATION: pack size stays as catalogued. Do not translate "500 g" into a different unit.
ANALYTICS: `floor:line_confirm`, `floor:line_missing`.
E2E: confirm, missing, wrong barcode.
PERFORMANCE_RISK: image optional. Do not block the line on image.

## S5 Substitute

ROLE: picker proposes. Manager or rule confirms if preference says so. Default: picker confirm is not enough when a price delta exists — second confirm on device, same person, explicit. Not a second app.
PURPOSE: pick a replacement without auto-apply.
ENTRY: S3.
EXIT: S3.
PRIMARY_CTA: confirm this SKU.
SECONDARY_CTA: back, no substitute.
DATA: candidates in stock, price delta paisa, preference or "none on file".
PERMISSIONS: assignee proposes. Post only on confirm.
STATES: no candidates, preference missing.
ERRORS: candidate went to 0.
OFFLINE: disabled.
ACCESSIBILITY: price delta in the label, not only red text.
LOCALIZATION: delta formatted at the edge.
ANALYTICS: `floor:sub_confirm`, `floor:sub_decline`.
E2E: cannot confirm without the confirm control. No auto path.
PERFORMANCE_RISK: candidate query capped. Not the whole catalog.

## S6 Pack verify

ROLE: packer.
PURPOSE: bag matches server line state.
ENTRY: pack-ready queue.
EXIT: S7 or back to pick.
PRIMARY_CTA: all lines match → ready.
SECONDARY_CTA: send line back to pick.
DATA: server confirmed qty per line.
PERMISSIONS: packer. Blocked if line state null.
STATES: blocked-no-line-state is not a silent pass.
ERRORS: qty mismatch.
OFFLINE: disabled.
ACCESSIBILITY: mismatch announced, not only a yellow row.
LOCALIZATION: same as S3.
ANALYTICS: `floor:pack_ready`.
E2E: mismatch blocks ready.
PERFORMANCE_RISK: one order.

## S8 Manager exceptions

ROLE: manager.
PURPOSE: what cannot move, plus unaccepted.
ENTRY: manager home.
EXIT: S9.
PRIMARY_CTA: open the oldest blocked or unaccepted.
SECONDARY_CTA: intake.
DATA: order id, status, age, block reason.
PERMISSIONS: manager. Not picker.
STATES: empty means nothing blocked. Say that.
ERRORS: load failed, list not shown as empty.
OFFLINE: last list stale, actions disabled.
ACCESSIBILITY: each row has status text.
LOCALIZATION: block reasons are codes, labels in catalog.
ANALYTICS: `manager:exception_open`.
E2E: failed load is not empty.
PERFORMANCE_RISK: paginate. Do not render unbounded history.

## S10 Intake

ROLE: manager.
PURPOSE: stop or resume new orders.
ENTRY: manager.
EXIT: stay.
PRIMARY_CTA: Close or Open, mapped to `isOpen`.
SECONDARY_CTA: Busy, Paused — visible disabled until API enforces them.
DATA: `isOpen`, `openNow`, hours.
PERMISSIONS: manager.
STATES: open, closed, hours-closed, unknown.
ERRORS: write failed, show previous mode.
OFFLINE: disabled.
ACCESSIBILITY: mode in text.
LOCALIZATION: Open/Closed/Busy/Paused in catalog.
ANALYTICS: `store:intake_change`.
E2E: close stops the flag the server already honors (`isOpen`).
PERFORMANCE_RISK: none.

## S12 Count session

ROLE: inventory.
PURPOSE: count a slice. Do not post.
ENTRY: S11.
EXIT: submit.
PRIMARY_CTA: submit for post.
SECONDARY_CTA: add by scan or search.
DATA: expected available, counted, reserved shown but not editable.
PERMISSIONS: counter cannot post.
STATES: draft, submitted.
ERRORS: duplicate SKU in session merges, does not double.
OFFLINE: add disabled.
ACCESSIBILITY: expected and counted both in the label.
LOCALIZATION: reason codes later, at post.
ANALYTICS: `inventory:count_submit`.
E2E: uncounted SKU unchanged after post of this session.
PERFORMANCE_RISK: session cap. Shopify quick count documents 1,000 variants per session (FACT). Use a cap. Do not load the store.

## S16 Catalog edit

ROLE: inventory or manager.
PURPOSE: fix identity or price for one SKU.
ENTRY: search.
EXIT: search.
PRIMARY_CTA: save price or availability.
SECONDARY_CTA: edit barcode, disabled until field exists.
DATA: product fields that exist. Hide GST if null, do not show 0.
PERMISSIONS: not floor.
STATES: not found, conflict.
ERRORS: paisa not integer, reject.
OFFLINE: disabled.
ACCESSIBILITY: price field labeled paisa or rupees, one unit, stated.
LOCALIZATION: names not auto-translated.
ANALYTICS: `catalog:price_change`.
E2E: save then read-back.
PERFORMANCE_RISK: one SKU.

## S17 Owner list

ROLE: owner.
PURPOSE: which store needs a person.
ENTRY: sign-in as owner.
EXIT: S18.
PRIMARY_CTA: enter the worst store.
SECONDARY_CTA: none.
DATA: name, late count, accepting or not.
PERMISSIONS: grant list only.
STATES: no grants.
ERRORS: do not show other tenants.
OFFLINE: stale list, enter disabled.
ACCESSIBILITY: store name is the row label.
LOCALIZATION: status words from catalog.
ANALYTICS: `owner:enter_store`.
E2E: cannot enter a store outside the grant.
PERFORMANCE_RISK: store count is small. Do not embed SKUs.
