/**
 * Swiggy partner-app auth screen: measured tokens and copy.
 *
 * Measured off the live Swiggy partner console (partner.swiggy.com/food/#!/login,
 * 2026-10-21): a white "Get Started" card (radius 20, padding 20/27) with the
 * identifier field (radius 16, 56px tall), a full-width "Continue" (radius 5,
 * 46px tall, grey until the field is valid), the terms line, the 3-step panel
 * and the "documents handy" list.
 *
 * Kept free of react-native imports so it can be unit-tested (the RN runtime
 * is Flow-typed and cannot be parsed by the node test runner).
 */
export const SWIGGY_AUTH = {
  card: '#ffffff',
  heading: '#2a3a50',
  body: '#3d4051',
  muted: 'rgba(2, 6, 12, 0.6)',
  placeholder: 'rgba(2, 6, 12, 0.4)',
  inputBorder: 'rgba(2, 6, 12, 0.15)',
  cta: '#e8541f',
  ctaDisabled: '#d4d5d9',
  ctaDisabledText: 'rgba(16, 16, 16, 0.3)',
  onCta: '#ffffff',
  steps: '#eef0fb',
  stepLabel: 'rgba(2, 6, 12, 0.6)',
  stepTitle: '#2a3a50',
  radiusCard: 20,
  radiusInput: 16,
  radiusCta: 5,
  inputHeight: 56,
  ctaHeight: 46,
} as const;

/** The three steps Swiggy shows under the card ("In just 3 easy steps"). */
export const SWIGGY_STEPS = [
  { step: 'STEP 1', title: 'Sign in with your phone number' },
  { step: 'STEP 2', title: 'Verify the OTP we text you' },
  { step: 'STEP 3', title: 'Enter your restaurant details' },
] as const;

/** "Keep these documents handy" — the paperwork a new restaurant needs. */
export const SWIGGY_DOCUMENTS = [
  'FSSAI License copy',
  'Your Restaurant menu',
  'Bank details',
  'GSTIN',
  'PAN card copy',
] as const;

/** The headline above the card (Swiggy rotates these on the console). */
export const SWIGGY_HEADLINES = [
  'Grow your restaurant online',
  'Reach customers far away from you',
  'Take more orders, less paperwork',
] as const;

/** The identifier field accepts a 10-15 digit number (with/without +country). */
export function isValidIdentifier(raw: string): boolean {
  return /^\+?\d{10,15}$/.test(raw.replace(/[\s()-]/g, '').trim());
}
