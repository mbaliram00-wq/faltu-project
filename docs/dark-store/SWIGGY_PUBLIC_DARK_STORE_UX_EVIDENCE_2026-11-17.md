# Public Swiggy Instamart dark-store UX evidence — 2026-11-17

## Evidence source and limits

Source: [Google Play — IM Retails Tasks, Swiggy Instamart](https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp). The official Google Play listing was observed on 2026-11-17, showed 100K+ downloads, and displayed an update date of 2026-09-14. Its public description calls it the Instamart dark-store operations app and names order fulfilment, inventory, sales and customer purchase insights.

The public listing screenshots were reviewed on 2026-11-17. This is direct visual evidence from the listing, not access to Swiggy source code, APIs, internal metrics or private operating procedures.

## Screenshot observations (FACT)

1. **Task tracking:** the screenshot titled "Track & work on tasks at the store" presents separate work cards with visible task-state labels including `UNLOADING`, `ITEM QC` and `PUT AWAY`.
2. **Location-led put-away:** the screenshot titled "Go to specific locations in the store" shows a put-away task with a location code (example visible: `A-3-D`), item count and a scan prompt referring to a 1D/2D QR code.
3. **Put-away location view:** the screenshot titled "Put away items around the store successfully" shows products positioned against short location identifiers such as `A2D`, `B5C` and `C0A`.
4. **Store layout context:** another public screenshot shows a simplified store-layout schematic with named location markers. It does not expose an authoritative route graph, navigation algorithm, shelf capacity model or task-optimisation rules.

These observations support task-state visibility, location-specific execution, scan-confirmed work and clear completion feedback in a public floor-work flow. The screenshots do not establish Swiggy's actual backend design, concurrency model, bin schema, capacity logic, route optimisation or exact process rules.

## Application to Faltu

| Pattern | Faltu destination | Decision | Constraint |
|---|---|---|---|
| Explicit task cards with state | `apps/picker-mobile` | Adopt the pattern | Keep one claimed task per picker until lock/route evidence supports batching |
| Location-specific pick guidance | Picker floor workflow | Adopt only from current catalog fields | Faltu can display only catalog-provided `Product.location`; no invented aisle/bin coordinates or map paths |
| Inbound unloading, item QC and put-away task cards | Future receiving workflow | Defer | Faltu has no verified receiving/GRN/put-away task contract in the current dark-store API; do not simulate state locally |
| Store-layout schematic | Future store configuration | Defer | No authoritative Faltu bin graph, aisle map, capacity data or route service exists; do not draw a decorative map |
| Scan before confirming the item/location | Existing inventory and picker scan flows | Adopt where API-backed | Resolve the scanned code through the server; unknown barcode remains an explicit error |
| Manager/store operations dashboard | `apps/dark-store-mobile` and `apps/dark-store-web` | Keep role-specific | Manager/partner manage acceptance, inventory and dispatch; they do not own picker/packer transitions |

## Explicit unknowns

- Whether the public screenshots represent all current Instamart floor workflows.
- Whether every store uses the same location-code grammar or put-away sequence.
- Whether the public store-layout schematic is a location index, a route guide or only a visual orientation aid; the screenshot alone cannot establish that.
- How Swiggy handles scan failure, substitutions, task reassignment, bin capacity, cycle counts and offline floor work internally.
- Any internal data model, service boundaries, routing algorithm or SLA not explicitly visible in public evidence.

Do not fill these unknowns with assumptions. Faltu's backend contract and store data remain authoritative.
## Public strategy context (not a workflow specification)

Swiggy's Q3 FY26 shareholder letter reports 1,136 active Instamart dark stores at quarter end, 4,217 sq ft average store area, and describes network capacity as under-utilised with scope to serve materially higher order volume. Reuters reported on 2026-10-22 that Swiggy planned to deepen Instamart presence in existing markets and improve warehouse efficiency rather than rely on rapid new-store additions. These are company/network-level strategy facts, not evidence of a specific operator-screen feature.

Faltu implication: measure utilisation, stock accuracy, pick/pack time, handoff delay, cancellations and contribution per store before adding complex WMS features or expanding the footprint. Treat these as pilot metrics; do not copy Swiggy's scale assumptions.

Sources:

- Official Google Play listing: https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp
- Swiggy Q3 FY26 shareholder letter: https://www.swiggy.com/corporate/wp-content/uploads/2026/01/Q3-FY2026-Shareholder-letter.pdf
- Reuters, 2026-10-22: https://www.reuters.com/world/india/indias-swiggy-posts-bigger-than-expected-quarterly-loss-2026-10-22/