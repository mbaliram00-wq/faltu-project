# web-tokens Module

**Last Updated:** 2026-08-20  
**Status: Implemented**  
**Package:** `@faltu/modules/web-tokens`

## Overview

Design tokens for all `*-web` and `*-mobile` surfaces: palette, focus-ring, scrim, z-scale, status tokens, spacing
(4px grid), radius. Single source of truth is `tokens.css` (light `:root` + `html.dark` block); RN values are enforced
to match by test (`tokens.test.ts`).

## Files

- `tokens.css` — CSS custom properties (light + dark), imported by all 9 `*-web` apps.
- `components.css` — shared component classes (`.wrap .card .badge .status` buttons/forms/tables), light base +
  `html.dark` ops overrides.
- `rn-tokens.ts` — React Native theme values (`light`/`dark` FaltuTheme objects: colors, space, radius, z). Node-safe,
  no RN import.
- `rn-hook.ts` — `useFaltuTheme({ dark?: boolean })` hook over `useColorScheme` (react-native core). Ops apps pass
  `{ dark: true }`, buyer follows the system scheme.
- `tokens.test.ts` — token presence, WCAG contrast, component-class, and CSS↔RN parity checks.

## Consumers

- Web apps: `import '@faltu/modules/web-tokens/tokens.css'` + `components.css` (relative path, same as before).
- Mobile apps: `import { useFaltuTheme } from '@faltu/modules/web-tokens/rn'` (workspace dep, `dist/` build).

## Convention

Never hardcode palette hexes in app code — web is test-enforced, mobile apps consume the RN theme. Light = buyer
surfaces; dark = ops apps (same split as web `html.dark`).