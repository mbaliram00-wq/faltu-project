# Localization Strategy

**Last Updated:** 2026-07-25
**Status: Planned** — Stage 1 API/docs English; multi-language product per research.

> **Related:** [research/LANGUAGE_STRATEGY.md](./research/LANGUAGE_STRATEGY.md) · [ADR-043](./adr/043-single-language-mvp.md) · [MULTI_CITY_CONFIG.md](./MULTI_CITY_CONFIG.md) · [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md)

---

## 1. MVP language

ADR-043: **single language (English)** for engineering MVP. Product localization follows city launch priority (Hindi and regional languages for India).

## 2. Architecture (target)

| Concern | Approach |
| --- | --- |
| Message format | ICU message syntax |
| Client libs | i18next or expo-localization + message catalogs |
| Currency display | Format from paisa integers at edges only |
| Dates | ISO in API; locale format in UI |
| Server errors | Stable `error.code`; localized message optional client-side |

## 3. Locale priority (product)

1. English (default)
2. Hindi
3. City-specific (e.g. Tamil, Telugu, Kannada, Bengali) as expansion needs

## 4. Content ownership

- Product/UX owns copy
- Engineering owns pipeline and pseudo-loc tests
- Legal owns policy translations

## 5. Testing

- Pseudo-localization in staging
- Screenshot tests for truncation
- No hardcoded user-facing strings in components once catalogs land

## 6. References

- [NAMING.md](./NAMING.md)
- [PRD.md](./PRD.md)
