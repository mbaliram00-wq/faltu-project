# 19 — Accessibility

**Status:** Partial
**Date:** 2026-10-07

Not tested on a device. Spec only. Do not claim WCAG pass.

- TalkBack: primary control has a label with the noun (order, SKU, qty, price delta).
- State: text + icon. Not color alone.
- Target: 44dp minimum on primary and line actions.
- Font scale: layout must not clip the CTA at large text. Floor line scrolls the meta, not the CTA off screen.
- Focus: header, then the one primary, then secondary. No trap in a sheet without a close.
- Reduced motion: no required animation.
- Color blindness: SLA and low-stock have words.
- One-handed: primary at bottom. No top-corner-only confirm.

Contrast: not measured. Implementation must check before calling a screen done. That test is not done now.
