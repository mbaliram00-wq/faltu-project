# 29 — Implementation readiness

**Status:** Historical
**Date:** 2026-10-07
**Superseded by [../SPEC.md](../SPEC.md).** The manager-console lock in this file was premature. Unknown competitor UI is still not a license to invent screens, and it is not a reason to delete required jobs.

**Gate:** research closed under the no-infinite-research rule. Unknown competitor operator UX is not a blocker.

## Closure

Private operator apps were not observed: Instacart Retailer/Shopper, Swiggy IM Retails, Blinkit store, Zepto dark-store, Square, Lightspeed. Marked **UNKNOWN** in doc 02. Public fetch did not produce operator workflows (Instacart retailers URL 404; Shopify help only confirms locations exist).

More searching would not change the architecture. Faltu has no barcode, shelf/bin, per-line picked flag, five-role auth, or multi-store switch API. An unseen competitor layout cannot be adopted, and it cannot unlock screens the server cannot back.

Insufficient evidence for a tap-count or visual copy is not permission to invent one.

## Locked UX (synthesis)

Evidence order: Faltu code > operator efficiency on the job this binary actually does > reliability > simplicity. Visual polish last. Competitor imitation: none.

| Decision | Lock | Doc |
|---|---|---|
| Job | Store-manager console. Pick/pack stay in `picker-mobile` | 04, 26 D1 |
| IA | Home / Orders / Stock / Earnings / More | 16 Model A |
| Nav | Custom tabs. No sixth tab. No Pick tab | 17 |
| Roles | One operator (partner JWT). admin/support: return complete only | 14 |
| Order states | Server machine only. No `RIDER_ARRIVING` | 18 |
| Inventory UI | Qty buckets. No damaged/expired/bin claims | 18, 26 D8 |
| Store | Show `store.name`. No switcher. Open/closed from `openNow` only | 15, 18 |
| AI | None. High-impact actions stay human | 22 |
| Offline | No mutation queue. Failed load disables actions | 19 |
| Home | Exception-first. Not sales-first, not AI-first | 26 D12 |

Home already answers: what needs attention, what is happening, what to do. Performance is today orders + revenue only. "How can I improve" stays empty. Honest empty beats a fake copilot.

## Shipped, do not redo

Rename, header `store.name`, SLA from `store.slaMinutes` or none (no silent 30), confirm on restock/auto-assign, disable actions when last load failed, stock search `q` + limit 40.

## Still forbidden without new server data

Barcode, shelf map, batch pick, new order/store enums, five-role nav, AI actions, offline mutation queue, catalog/price editor, cycle count, store pause if no API.

## World-class test

"Faster than merchant app + WhatsApp + spreadsheet" — **not met**. This console is faster only for accept, watch, dispatch, crude restock. Do not label it a grocery OS.

New screens: no, until a named slice is asked and the server can back it.
