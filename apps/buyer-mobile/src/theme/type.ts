/**
 * Typography scale (buyer mobile).
 * Screens must use these instead of ad-hoc fontSize/lineHeight so headings,
 * labels and captions stay consistent across the app.
 */
export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  section: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  label: { fontSize: 13, lineHeight: 17, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} as const;

/** Minimum touch target (iOS HIG 44pt / Material 48dp). */
export const MIN_TAP_TARGET = 44;
