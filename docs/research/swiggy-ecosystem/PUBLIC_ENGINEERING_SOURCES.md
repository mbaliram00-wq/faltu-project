# Public Engineering Sources — Swiggy

**Status:** Implemented
Register of Swiggy **engineering** publications (*Swiggy Bytes*) consulted for architecture claims — kept apart from press/product evidence ([APPLICATION_INVENTORY.md](APPLICATION_INVENTORY.md), [PRODUCT_ECOSYSTEM_MAP.md](PRODUCT_ECOSYSTEM_MAP.md)) and from on-device APK evidence ([TARGET_REGISTER.md](TARGET_REGISTER.md), [REA_EVIDENCE_LEDGER.md](REA_EVIDENCE_LEDGER.md)).

Rule: every engineering claim needs a fetched URL or an explicit miss. Failed fetches are recorded as such — never paraphrased from memory. No row in this file recommends a Faltu code change; the 2026-10-21 audit ([audit-2026-10-21.md](../../audit/audit-2026-10-21.md)) did not fetch engineering posts, which is why this register exists.

**Inspection date:** 2026-10-22.

**Transport context:** `bytes.swiggy.com` times out from this environment across sessions (2026-10-20…2026-10-22). Wayback captures (2025-08-26) show the URL responding HTTP 307 to `medium.com/m/global-identity-2?…`, i.e. the publication is Medium-hosted behind a bot wall; `medium.com` returns 403 to automated fetch, `blog.swiggy.com` 404s, freedium/Google cache fail, and the session websearch returned zero results. Direct content fetch is therefore unavailable today.

## Register

| # | Title + URL | Pub date | Inspection result | Class | Page quote (provenance) | Faltu relevance |
|---|---|---|---|---|---|---|
| 1 | *Architecture & design principles behind Swiggy's Delivery Partners app* — [bytes.swiggy.com/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a](https://bytes.swiggy.com/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a) | 2019 (date not re-verifiable today) | Re-fetch attempted 2026-10-22: timeout. Existence confirmed via Wayback capture of the exact URL dated 2025-08-26 (capture stores only the 307 redirect → Medium handoff). | **VERIFIED** (content quoted in [SWIGGY_SYNC_MAP.md](../../SWIGGY_SYNC_MAP.md), verified in the session that wrote it) / **UNKNOWN** (today's content re-check — fetch failed, nothing re-read) | Quotes carried from SWIGGY_SYNC_MAP row: RN UI + native layer for long-running background work; 4–5 h delivery sessions tracking location in background; event-driven pub-sub sync; order lifecycle as a finite state machine. | Same shape as `apps/delivery-mobile` + the single `packages/modules/order/src/state-machine.ts` + ws-gateway sync. **Do not** widen 2019 statements into claims about Swiggy's 2026 topology; no second order machine, no new services justified from this row. |
| 2 | POI / precision-geofence semantic layer — *Swiggy Bytes*, 25 May 2026 — **URL missing** | 25 May 2026 | URL not found (websearch dead, bytes domain unfetchable) 2026-10-22. | **UNKNOWN** | Quote exists in-repo from an earlier session that had the source ([live-tracking-evidence.md](../../audit/live-tracking-evidence.md)): *"marked as having 'reached' a location when they cross the POI boundary instead of when they enter an arbitrary radius"* — gate identification learned from GPS traces (~70% accuracy pre-validation). Provenance of that session could not be reproduced today. | Concept only (POI-boundary arrival vs radius) — grounds no Faltu change at current scale; Faltu's dispatch geofence story stays radius-based. |
| 3 | Probabilistic, region-consistent ETA model — *Swiggy Bytes*, 7 Oct 2026 — **URL missing** | 7 Oct 2026 | URL not found (same transport failure) 2026-10-22. | **UNKNOWN** | One-line mention in [live-tracking-evidence.md](../../audit/live-tracking-evidence.md) only; no quote beyond attribution. | Buyer-facing ETA is live with honest provenance in Faltu; a probabilistic-model rewrite needs more than this URL-less one-liner. |

## Explicit misses

- Rows 2 and 3 have **no URL**. Until one is located, treat the *Swiggy Bytes* 2026 citations in `docs/audit/live-tracking-evidence.md` as unavailable-for-reverification; do not invent titles, hosts, or slugs for them.
- No other Swiggy engineering post was consulted this session. Press sources stay out of this file (they belong to the product docs above).
