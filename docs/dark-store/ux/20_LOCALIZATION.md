# 20 — Localization

**Status:** Partial
**Date:** 2026-10-07

`apps/dark-store-mobile/src/copy.ts` has a locale hook (en / hi / bho used by `t()`). Not a full catalog. Partner-web is English.

Target catalogs before those strings ship on a new screen: English, Hindi, Bhojpuri.

Architecture prep only, no strings yet: Maithili, Urdu. Urdu needs RTL. Do not build RTL in this phase. Do not ship Urdu as LTR English.

Do not translate pack size ("500 g") into another unit. Do not machine-translate product names.

Status labels: one map, `statusLabel()` in `@faltu/utils/ops`, then catalog strings. No second map in the screen.

Local terms (kirana, pack, loose) wait on a glossary pass. Do not invent Bhojpuri copy in a design doc and call it research.
