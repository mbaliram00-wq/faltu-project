# 21 — Localization

**Status:** Partial

FACT: `apps/dark-store-mobile/src/copy.ts` has en / hi / bho for tabs and primary actions. Persisted in AsyncStorage `faltu_partner_locale`. Most help copy is still English. No Maithili or Urdu. No RTL.

India-first constraints from the brief (low-end Android, glare, noise, shared device, bad barcodes) are requirements, not researched field notes. CLASS: RECOMMENDATION, confidence medium as engineering constraints, low as user research. No store visit this session.

RECOMMENDATION:

- Do not add three languages in the same change as a redesign.
- Architecture, when started: one string table, same keys as picker if surfaces merge. Not now.
- Bhojpuri/Hindi need a human glossary (stock, pack, rider, bill). Machine translation of "SLA" and "dispatch" will be wrong.
- RTL (Urdu) is a layout project. Partner rows are `row` + `flex-end` actions. Not ready.
- Short labels. Tabs already short (Home, Orders, Stock).

Gate item "localization defined" = this constraint list only. Copy is not approved. Checkbox fails.
