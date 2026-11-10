# Accessibility Standard

**Last Updated:** 2026-11-10  
**Status:** Partial — accessibility requirements are established; coverage varies by app and must be verified per surface.

> **Related:** [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md) · [UI_UX_AUDIT_STANDARD.md](./audit/UI_UX_AUDIT_STANDARD.md) · [TESTING_STRATEGY.md](./TESTING_STRATEGY.md)

## 1. Target

| Platform | Standard |
| --- | --- |
| Web | WCAG 2.2 Level AA target; validate applicable criteria and document exceptions |
| Mobile | Native platform accessibility APIs and WCAG-aligned interaction; test TalkBack and supported screen readers |

Existing web/mobile applications, shared semantic tokens and accessibility-related tests are present in the repository. Their existence does not establish complete conformance. Track verified coverage in app-specific audits.

## 2. Required interaction criteria

- Every informative image has a meaningful text alternative; decorative imagery is hidden from assistive technology.
- Controls expose the correct role, name, value, state and hint. Touch targets meet the 44×44 dp/pt project baseline.
- Focus order is logical; web focus is visible and restored after dialogs or navigation where expected.
- Forms have persistent labels, associated errors and announced validation/status feedback.
- Contrast is measured for text, icons and controls in light and dark themes. Do not use color as the only status signal.
- Layout survives system font scaling, browser zoom, Devanagari text expansion and narrow viewports.
- Reduced-motion preferences are respected. Do not rely on motion to communicate a state.
- Async changes, loading, errors and confirmations are announced without repeatedly interrupting users.
- Destructive and high-impact actions have explicit labels and appropriate confirmation/recovery.

## 3. Verification

Use the actual app's configured tools and tests. Include automated web checks (for example axe where configured), keyboard-only navigation, zoom/reflow, TalkBack/VoiceOver, large text, contrast measurement and reduced-motion verification as applicable. A lint rule or source assertion is not a full accessibility audit.

Record exact app, revision, browser/device, OS, viewport, test setup, outcome and remaining exceptions. Do not claim WCAG certification based on automated scans alone.

## 4. Release gate

P0/P1 accessibility defects in core buyer or operational journeys block release of the affected surface until fixed or explicitly risk-accepted by the product owner. Severity follows the user impact rubric in [UI_UX_AUDIT_STANDARD.md](./audit/UI_UX_AUDIT_STANDARD.md).

## 5. References

- [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md)
- [UI_UX_AUDIT_STANDARD.md](./audit/UI_UX_AUDIT_STANDARD.md)
- [apps/APP_INTERNALS.md](./apps/APP_INTERNALS.md)
