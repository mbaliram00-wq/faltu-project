# Accessibility Standard

**Last Updated:** 2026-07-25
**Status: Planned** — design system notes exist in UI_UX_SYSTEM; no client apps to enforce yet.

> **Related:** [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md) · [SCREEN_ARCHITECTURE.md](./SCREEN_ARCHITECTURE.md) · [TESTING_STRATEGY.md](./TESTING_STRATEGY.md)

---

## 1. Target

| Platform | Standard |
| --- | --- |
| Web | WCAG 2.2 Level AA |
| Mobile | Platform a11y APIs + WCAG-aligned UX |

## 2. Component checklist

- [ ] Text alternatives for non-decorative images
- [ ] Focus order and visible focus
- [ ] Contrast tokens from design system
- [ ] Form labels and error announcements
- [ ] Touch targets ≥ 44×44 pt (mobile)
- [ ] Reduced motion respected

## 3. Testing

| Type | Tools (target) |
| --- | --- |
| Automated | axe / eslint-plugin-jsx-a11y (web) |
| Manual | Keyboard-only, VoiceOver, TalkBack |
| CI gate | Fail on critical axe violations when apps exist |

## 4. Release gate

Accessibility bugs SEV based on user impact; blockers for launch of buyer-facing surfaces.

## 5. References

- UI_UX_SYSTEM accessibility sections
- [apps/APP_INTERNALS.md](./apps/APP_INTERNALS.md)
