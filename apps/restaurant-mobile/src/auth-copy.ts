/**
 * Faltu Partner auth tokens and onboarding copy.
 * The phone-first form hierarchy is informed by observable partner patterns;
 * the colour, wording and interaction states remain Faltu-owned.
 *
 * The sign-in keeps a clear, high-contrast form card and server-driven OTP
 * policy. Its layout is a workflow benchmark, not a reproduction of Swiggy branding.
 *
 * Kept free of react-native imports so it can be unit-tested (the RN runtime
 * is Flow-typed and cannot be parsed by the node test runner).
 */
export const PARTNER_AUTH = {
  card: '#ffffff',
  heading: '#2a3a50',
  body: '#3d4051',
  muted: 'rgba(2, 6, 12, 0.6)',
  placeholder: 'rgba(2, 6, 12, 0.4)',
  inputBorder: 'rgba(2, 6, 12, 0.15)',
  cta: '#0f766e',
  ctaDisabled: '#d4d5d9',
  ctaDisabledText: 'rgba(16, 16, 16, 0.3)',
  onCta: '#ffffff',
  steps: '#f1f5f9',
  stepLabel: 'rgba(2, 6, 12, 0.6)',
  stepTitle: '#2a3a50',
  radiusCard: 20,
  radiusInput: 16,
  radiusCta: 5,
  inputHeight: 56,
  ctaHeight: 46,
} as const;

/** The three steps shown under the partner sign-in card. */
export const PARTNER_STEPS = [
  { step: 'STEP 1', title: 'Sign in with your phone number' },
  { step: 'STEP 2', title: 'Verify the OTP we text you' },
  { step: 'STEP 3', title: 'Enter your restaurant details' },
] as const;

/** "Keep these documents handy" — the paperwork a new restaurant needs. */
export const PARTNER_DOCUMENTS = [
  'FSSAI License copy',
  'Your Restaurant menu',
  'Bank details',
  'GSTIN',
  'PAN card copy',
] as const;

/** Faltu-owned headlines for the partner sign-in surface. */
export const PARTNER_HEADLINES = [
  'Grow your restaurant with local customers',
  'Manage every order from one place',
  'Keep your kitchen moving smoothly',
] as const;

/** The identifier field accepts a 10-15 digit number (with/without +country). */
export function isValidIdentifier(raw: string): boolean {
  return /^\+?\d{10,15}$/.test(raw.replace(/[\s()-]/g, '').trim());
}
