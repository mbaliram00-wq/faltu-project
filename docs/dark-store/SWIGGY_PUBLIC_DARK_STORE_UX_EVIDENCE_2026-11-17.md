# Public Swiggy Instamart dark-store UX evidence — 2026-11-17

## Evidence source and limits

Source: [Google Play — IM Retails Tasks, Swiggy Instamart](https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp). The listing was observed on 2026-11-17, showed 100K+ downloads, and displayed an update date of 2026-11-11. Its public description calls it the Instamart dark-store operations app and names order fulfilment, inventory, sales and customer purchase insights.

The public listing screenshots were reviewed on 2026-11-17. This is direct visual evidence from the listing, not access to Swiggy source code, APIs, internal metrics or private operating procedures.

## Screenshot observations (FACT)

1. **Task tracking:** the screenshot titled "Track & work on tasks at the store" presents separate work cards with visible task-state labels including `UNLOADING`, `ITEM QC` and `PUT AWAY`.
2. **Location-led put-away:** the screenshot titled "Go to specific locations in the store" shows a put-away task with a location code (example visible: `A-3-D`), item count and a scan prompt referring to a 1D/2D QR code.
3. **Put-away location view:** the screenshot titled "Put away items around the store successfully" shows products positioned against short location identifiers such as `A2D`, `B5C` and `C0A`.

These observations support task-state visibility, location-specific execution and scan-confirmed work in the floor workflow. The screenshots do not establish Swiggy's actual backend design, concurrency model, bin schema or exact process rules.

## Application to Faltu

| Pattern | Faltu destination | Decision | Constraint |
|---|---|---|---|
| Explicit task cards with state | `apps/picker-mobile` | Adopt the pattern | Keep one claimed task per picker until lock/route evidence supports batching |
| Location-specific put-away/pick guidance | Picker floor workflow | Test only | Faltu can display only catalog-provided `Product.location`; no invented aisle/bin coordinates |
| Scan before confirming the item/location | Existing inventory and picker scan flows | Adopt where API-backed | Resolve the scanned code through the server; unknown barcode remains an explicit error |
| Manager/store operations dashboard | `apps/dark-store-mobile` and `apps/dark-store-web` | Keep role-specific | Manager/partner manage acceptance, inventory and dispatch; they do not own picker/packer transitions |

## Explicit unknowns

- Whether the public screenshots represent all current Instamart floor workflows.
- Whether every store uses the same location-code grammar or put-away sequence.
- How Swiggy handles scan failure, substitutions, task reassignment, bin capacity, cycle counts and offline floor work internally.
- Any internal data model, service boundaries, routing algorithm or SLA not explicitly visible in public evidence.

Do not fill these unknowns with assumptions. Faltu's backend contract and store data remain authoritative.