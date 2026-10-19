# 24 — Screen contracts

**Status:** Partial
**Date:** 2026-10-07

Not approved. Contracts for the minimum set. Others do not exist yet.

Shared: store name, person name, mutate disabled offline and after failed load, text+icon status, 44dp primary, TalkBack label, paisa integers, strings from catalog.

## Exceptions (manager home)

SCREEN: Exceptions
USER: store manager
PURPOSE: what cannot move, plus unaccepted
ENTRY: manager session
EXIT: order detail
PRIMARY CTA: open oldest blocked or unaccepted
SECONDARY CTA: store intake
DATA: id, status, age, block reason
PERMISSIONS: manager
STATES: loading, empty ("nothing blocked"), error, stale
ERRORS: failed load is not empty
OFFLINE: stale, CTA disabled
ACCESSIBILITY: status in the row label
LOCALIZATION: reason codes
ANALYTICS EVENTS: manager:exception_open when a pipeline exists
E2E CASES: failed load ≠ empty
PERFORMANCE RISKS: paginate

## Floor line

SCREEN: Line
USER: picker assignee
PURPOSE: confirm one line
ENTRY: locked task
EXIT: next line or task done
PRIMARY CTA: confirm needed qty
SECONDARY CTA: missing, substitute
DATA: name, pack, unit, need, on-hand, location or unknown
PERMISSIONS: assignee. Blocked without lock API
STATES: ok, short, no location, wrong barcode
ERRORS: lookup ≠ line. Hard stop
OFFLINE: CTA disabled
ACCESSIBILITY: need and on-hand in the label
LOCALIZATION: do not translate pack size
ANALYTICS EVENTS: floor:line_confirm
E2E CASES: second user cannot claim; wrong barcode stops
PERFORMANCE RISKS: one order. Image optional

## Count session

SCREEN: Count session
USER: inventory manager
PURPOSE: count a slice, submit, not post
ENTRY: counts
EXIT: submit
PRIMARY CTA: submit for post
SECONDARY CTA: add by scan or search
DATA: expected available, counted, reserved read-only
PERMISSIONS: counter cannot post
STATES: draft, submitted
ERRORS: blank qty does not mean zero
OFFLINE: add disabled
ACCESSIBILITY: expected and counted both spoken
LOCALIZATION: reason codes at post
ANALYTICS EVENTS: inventory:count_submit
E2E CASES: uncounted SKU unchanged after post
PERFORMANCE RISKS: cap the session. Do not load the store

## Owner stores

SCREEN: Stores
USER: owner
PURPOSE: which store needs a person
ENTRY: owner session
EXIT: enter store
PRIMARY CTA: enter worst store
SECONDARY CTA: none
DATA: name, late count, accepting
PERMISSIONS: grant list
STATES: no grants, stale
ERRORS: no other tenants
OFFLINE: enter disabled
ACCESSIBILITY: store name is the label
LOCALIZATION: status words
ANALYTICS EVENTS: owner:enter_store
E2E CASES: cannot enter outside grant
PERFORMANCE RISKS: no SKUs on this list

Pack verify, substitute, intake, catalog edit: same shape as `research/FINAL_SCREEN_CONTRACTS.md`. Still not approved.
