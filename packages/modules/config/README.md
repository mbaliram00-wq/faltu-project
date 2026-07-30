# `@faltu/modules/config`

Multi-city config + feature flags + Stage 7 serviceability.

- Cities: Gurgaon + Bengaluru anchors (`lat`/`lng`/`radiusKm`); Redis `werone:city:{slug}`
- Flags: booleans + killSwitch; Redis `werone:flags`; admin PATCH
- Serviceability: `GET /config/serviceability?lat=&lng=` (haversine + hours)

**HTTP:** `/config/cities`, `/config/serviceability`, `/config/flags`  
Doc: [docs/modules/config.md](../../../docs/modules/config.md) · [SERVICEABILITY.md](../../../docs/SERVICEABILITY.md)
