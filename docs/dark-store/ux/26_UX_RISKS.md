# 26 — UX risks (adversarial)

**Status:** Partial
**Date:** 2026-10-07

Attack on the proposed UX. Not a polish pass.

| Pressure | Failure if we ship the weak version | Redesign |
|---|---|---|
| 30 orders | Shared list, two pickers, one bag | Assignment lock or do not ship pick |
| 10k SKUs | Stock tab mounts the catalog | Server page. Session cap on counts |
| Rider waiting | Sort key invented | No chip until a field exists |
| New employee | JWT paste, no attribution | PIN per person or do not ship shared device |
| Poor network | Queued accept double-applies | Mutations disabled |
| Low battery / low-end Android | Five tabs, images, glass | One primary, no glass, image optional |
| Barcode fails | Dead end | Search + confirm. No one-tap wrong SKU |
| Wrong shelf | Map with fake bins | "location unknown" |
| Wrong stock | +10 | Count session, reserved excluded |
| Substitution | AI one-tap | Confirm. Preference labeled if missing |
| Store overloaded | Busy label, orders still arrive | Do not show Busy |
| Dual role | Tabs morph, open pick dropped | Switch blocked while lock held |
| Accidental pause | No undo | Confirm close and open |
| Color-only SLA | Unreadable in sun | Text |

2-second test: fails for any home that is not the queue.
One-handed: fails if confirm is in the header.
Learn: fails if picker and manager share Earnings/More.
Recover: fails if empty and error look the same.
Scale: fails on reload-all.
Offline: fails if a queue exists.

World-class test (faster than merchant app + spreadsheet + WhatsApp): **not met**. Do not claim it.

Restaurant workflows: rejected. Out of scope.
