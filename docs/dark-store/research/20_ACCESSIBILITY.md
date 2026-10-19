# 20 — Accessibility

**Status:** Partial

FACT:

- `Press` / `Btn` default `accessibilityRole="button"`.
- Order row, accept, search, filters, restock, tabs, theme, JWT field have labels.
- Toast is a View; `AccessibilityInfo.announceForAccessibility` fires for toast and new order and live connect.
- Pills include text, not color alone.
- Section titles use header role.
- Loading skeleton has "Loading".
- No `allowFontScaling={false}` found in the audit grep. Default scaling likely on. Not tested.
- No reduced-motion branch. No contrast measurement. No 44×44 audit. TalkBack not run this session.

RECOMMENDATION: do not claim WCAG. Before any visual pass: TalkBack on Home accept, order detail decline, stock restock. Hit target min 44dp on Accept. Status text stays. Never color-only SLA (already text).

One-handed: accept is on the card's end edge. On LTR that is the right thumb. Not verified on device.

Gate: accessibility is **defined as gaps**, not as a passed audit. Checkbox in doc 29 stays open.
