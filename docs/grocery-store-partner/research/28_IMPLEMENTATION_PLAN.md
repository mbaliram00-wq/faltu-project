# 28 — Implementation plan

**Status:** Partial

Gate waived by user on 2026-10-07. Still forbidden: barcode, shelf map, new order or store states, five-role nav, AI actions, offline mutation queue. No API for those.

Slices 1–5 shipped. Next shipped slice: stock search uses `listStoreProducts(storeId, { q, limit: 40 })`. Home low/out counts come from inventory rows, not the product page.

| Order | Slice | Why first | Out |
|---|---|---|---|
| 0 | Nothing, until doc 29 is explicitly waived for a named slice | Gate | UI redesign |
| 1 | Rename visible strings to Faltu Grocery Store Partner (`app.json` name, sign-in title, header). Not applicationId | User ask. No behavior change | New screens |
| 2 | Header shows `store.name` | Multi-store confusion. Data already loaded | Switcher |
| 3 | SLA fallback: use city/store SLA, never silent 30 | Wrong urgency | New timer UI |
| 4 | Confirm on restock and auto-assign | Destructive | Cycle count |
| 5 | Disable actions when last load failed | Offline honesty | Queue |

Not planned: picker merge, barcode, Hindi, copilot, charts, FlashList, NativeWind, Firebase.

Verify for slice 1–5 when approved: `pnpm --filter @faltu/partner-mobile build` (tsc). No unit tests exist. Do not add a framework. A rename needs no test. SLA fallback and confirm logic need one assert if logic moves into `@faltu/utils/ops` — only if the slice is approved.

partner-web strings should match if slice 1 is approved. Same name. Do not let the twins diverge on the title.

Success test from the brief ("faster than merchant app + WhatsApp + spreadsheet"): **not met** and not claimed. This console is faster than WhatsApp only for accept and crude restock. Reject a world-class label.
