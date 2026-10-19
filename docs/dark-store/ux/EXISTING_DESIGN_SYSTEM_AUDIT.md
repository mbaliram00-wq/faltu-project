# Existing design system audit

**Status:** Partial
**Date:** 2026-10-07

Local ops theme in `ui.tsx`. Dark default. Light via AsyncStorage. Feather icons. Status pill has text, not color alone.

`@faltu/web-tokens` is a dependency. Mobile screens do not import it. dark-store-web uses `tokens.css`.

`ui.tsx` header comment includes kitchen mobile. Do not add restaurant components to this kit.

No NativeWind. No Liquid Glass. No motion system. Skeletons and empty states exist.

LOW_STOCK_QTY = 5 duplicated as a client constant. Not a design token. Not server truth.
