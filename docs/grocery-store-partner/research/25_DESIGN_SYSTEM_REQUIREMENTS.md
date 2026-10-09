# 25 — Design system requirements

**Status:** Partial

Use what exists. Do not add a library.

| Token | Source | Rule |
|---|---|---|
| Color, space, radius | `useOpsTheme()` in `apps/partner-mobile/src/ui.tsx` | no new palette |
| Status tone | `statusTone` / `statusLabel` in `@faltu/utils/ops` | one map |
| Money | `paisa()` integer paisa | no floats, no "cents" |
| Icons | Feather, already used | no second icon set |
| Type | system, weights already in screens | no custom font download on low-end Android |
| Web twin | `packages/modules/web-tokens` | partner-web already imports it. Mobile does not. Do not force a rewrite to match web CSS |

Components to reuse: `Btn`, `Card`, `Pill`, `Kpi`, `Empty`, `SkeletonList`, `Toast`, `Press`, `LiveDot`, `SectionTitle`.

Requirements before any visual pass (not a license to restyle now):

- Text + color for status.
- Accept target ≥ 44dp.
- Store name in header, not only id prefix.
- Toast remains announced.
- Dark default stays (store floor, glare is a brief concern — light theme already exists; do not remove it).
- No motion that conveys state alone.

`@faltu/web-tokens` dependency on mobile is unused by screens. Removing it is a cleanup, not a design project. Not in this gate.

Name: sign-in and header title become **Faltu Grocery Store Partner** when a rename slice is explicitly approved. `app.json` `name` / Android label same string. Package id `app.faltu.partner` stays. Renaming the applicationId is a store-listing migration, out of scope.
