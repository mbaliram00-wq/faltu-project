# Localization Strategy

**Last Updated:** 2026-11-10  
**Status:** Partial — English-first implementations exist across multiple app surfaces; regional-language coverage and persistence are not uniform and must be verified per app.

> **Related:** [research/LANGUAGE_STRATEGY.md](./research/LANGUAGE_STRATEGY.md) · [ADR-043](./adr/043-single-language-mvp.md) · [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md) · [audit/UI_UX_AUDIT_STANDARD.md](./audit/UI_UX_AUDIT_STANDARD.md)

## 1. Product language policy

English is the engineering baseline. Hindi is the first localization target for Bihar-facing journeys where enabled. Bhojpuri, Maithili and Urdu are product/research targets only where explicitly approved and implemented; they are not to be presented as supported merely because copy is prepared for them.

Each app must be assessed independently. A locale is shipped only when a real catalog, provider wiring, locale selection/persistence, fallback, critical journey translation and native-speaker review are evidenced. API/docs English or a partial string dictionary does not prove complete UI localization.

## 2. Implementation requirements

| Concern | Requirement |
| --- | --- |
| Message format | Use the app's established localization approach; do not introduce another library without a product/engineering case |
| Currency | Store and calculate integer paisa; format INR only at the UI boundary |
| Dates / times | Keep API timestamps unambiguous; display using selected locale and correct local timezone |
| Quantities | Localize numbers where appropriate while keeping pack size, unit and serving clear |
| Server errors | Use stable error codes; map to reviewed localized guidance instead of raw exceptions |
| Text layout | Support Devanagari line height, longer translated text, mixed-script search and font fallback |
| Voice | Where enabled, support permission denial, no-speech, low confidence, transcript correction, cancel and network failure |
| Urdu | Where enabled, validate RTL layout, mixed-direction identifiers, numeric values and inputs |

## 3. Review and ownership

Product/UX owns customer-facing terminology; engineering owns catalogs, fallback, persistence and technical formatting; qualified native speakers review language quality. Legal/policy wording requires approved translation before being treated as authoritative.

Do not use machine translation or AI-generated text as final wording for food safety, allergens, refunds, cancellation, payment or legal/policy content without human review.

## 4. Verification

For each app and locale, test:

- Locale selection, persistence after relaunch and session/account changes.
- Missing key and fallback behavior; pluralization and interpolation.
- Long strings, Devanagari line-height, truncation, font fallback and mixed-script search.
- Dates, time, INR, quantity and errors.
- Complete critical journeys, including offline/error/permission recovery.
- Native screen-reader labels and web keyboard/focus behavior in the target locale.
- Voice permission/no-speech/low-confidence/cancel where voice is implemented.

Report exact catalog/provider paths, journey, test command, device/browser and human-review status. Do not claim localization coverage without an audited inventory.

## 5. Locale rollout order

1. English baseline and functional completeness.
2. Hindi for approved Bihar buyer and operational journeys.
3. Bhojpuri and Maithili only after product scope, glossary and native-speaker review.
4. Urdu only when enabled with complete RTL and mixed-direction validation.

