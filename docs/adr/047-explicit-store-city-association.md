# ADR-047: Explicit Store-to-City Association

**Status:** Proposed — implementation is on a review branch; promote to Accepted after domain-owner review
**Date:** 2026-11-14
**Last Updated:** 2026-11-14
**Author:** Faltu Architecture Review
**Cross-reference:** [ADR-039: Geospatial Index Strategy](039-geospatial-index-strategy.md), [ADR-043: Single-Language MVP](043-single-language-mvp.md), [SERVICEABILITY.md](../SERVICEABILITY.md), [MULTI_CITY_CONFIG.md](../MULTI_CITY_CONFIG.md)

## Context

Faltu's city configuration contains one `defaultStoreId` per city. Serviceability used that field to resolve outlet operating hours. This was sufficient for the legacy city-anchor store but did not identify the owning city for additional outlets.

The Store table already owns outlet coordinates, radius, approval and intake state, but did not own an explicit city-config key. As a result, a store-specific probe for a non-default outlet could evaluate distance and intake while failing to resolve the correct city hours. The buyer-supplied `citySlug` is not a trustworthy replacement: it describes the destination's requested context and must not decide an outlet's operating schedule.

Faltu intends to serve Bihar first, but approved city fees, hours, SLA, radius, timezone, real store coordinates and launch outlets have not been established by this code review. This ADR therefore addresses the reusable ownership boundary; it does not create a Bihar city or a delivery promise.

## Decision

Add nullable `Store.citySlug` as the explicit association between an outlet and an existing `CityConfig.slug`.

- Admins may set outlet coordinates, optional radius and `citySlug` through the existing admin-only `PATCH /config/stores/:storeId/geo` operation.
- A supplied city slug must resolve to an existing city configuration before it is persisted.
- Store-specific serviceability resolves opening hours and city identity from `Store.citySlug`, not the buyer's city label.
- A persisted store that cannot resolve an explicit city mapping or a legacy `CityConfig.defaultStoreId` association fails closed for serviceability.
- An explicitly city-mapped store without a complete outlet coordinate pair, or with an unknown city slug, also fails closed.
- Existing rows with `citySlug = null` retain the legacy `CityConfig.defaultStoreId` compatibility path only when the store is that city's configured default. No automatic backfill is performed because a store's city must not be guessed from its state string, address text or coordinates.
- The GeoHash candidate index is marked dirty before coordinate/city changes; serviceability falls back to the full database scan until an admin rebuild completes.
- Store-facing SLA/fulfilment lookup uses the explicit city association where present. Dispatch candidate GPS lookup uses the order's actual outlet coordinate when available, with the old city anchor retained as a fallback for legacy stores.

The association is an outlet-to-city configuration link, not a buyer location, service-area polygon, or capacity guarantee.

## Consequences

### Positive

- Non-default outlets can resolve their own city's timezone, opening hours and SLA.
- Buyer-supplied city labels cannot override a restaurant's or dark store's operating schedule.
- New outlets cannot silently inherit a generic city-center coordinate when their explicit city mapping lacks outlet coordinates.
- Existing stores remain compatible until an administrator verifies and assigns their city.

### Negative

- New schema field and migration are required.
- Admins must explicitly assign and verify city mapping and coordinates for every non-default outlet before serviceability can be enabled.
- The current city-wide surge anchor/timezone and capacity model still require a separate multi-city review; this ADR does not claim those concerns are fully solved.

### Neutral

- City fees, free-delivery thresholds, open/close hours, SLA, radius and timezone remain in the current city configuration.
- Null city mappings remain supported only as a compatibility path for the historical default store.
- No new infrastructure, service, queue or database is introduced.

## Alternatives Considered

| Alternative | Reason for Rejection |
| --- | --- |
| Continue using only `defaultStoreId` | Represents one default outlet and cannot safely identify every restaurant or grocery outlet in a city. |
| Infer city from `Store.state` or free-text `location` | State is not a city identifier; free-text address is ambiguous and not a stable configuration key. |
| Trust buyer request `citySlug` | Allows the caller's location label to determine outlet hours and can misstate availability. |
| Create a separate CityStore mapping table immediately | Adds joins and a second configuration surface without current evidence of multiple-city membership or store-specific configuration overrides. Revisit if an outlet must serve multiple distinct operational zones. |

## Migration Plan

1. Add nullable `Store.citySlug` and an index using an additive Prisma migration.
2. Deploy code that understands both explicit city association and the legacy null fallback.
3. Admin verifies city configuration, outlet coordinates and radius before setting `citySlug`.
4. Rebuild the GeoHash coverage index after location changes.
5. Test serviceability, checkout revalidation and store fulfilment on each configured outlet.
6. Backfill legacy outlets only from verified business records; never infer or mass-assign a Bihar city based on state text.
7. Consider making `citySlug` mandatory only after every live store has a verified mapping and the migration/rollback plan has been reviewed.

## Acceptance Evidence

- Unit tests cover non-default outlet city-hour resolution, mismatched buyer city labels, unknown city slugs and incomplete location fail-closed behavior.
- A real PostgreSQL migration test and `pnpm verify` must pass against the exact PR head before merge.
- A staged checkout test must prove that quote and checkout use the same selected outlet city and destination.
- Bihar launch readiness remains blocked until actual city config and outlet coordinates are approved.

## References

- [Serviceability and location architecture](../SERVICEABILITY.md)
- [Multi-city configuration](../MULTI_CITY_CONFIG.md)
- [API contract](../API.md)
- [Migration](../../packages/db/prisma/migrations-baseline/20261114120000_store_city_slug/migration.sql)
