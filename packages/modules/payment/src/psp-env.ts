/**
 * Boot guard: a live PSP is mandatory in production (P0 — mock PSP must never
 * settle real orders). Throws at composition-root startup so a misconfigured
 * deploy fails fast instead of silently fake-confirming payments.
 */
export function assertLivePspInProduction(
  pspConfigured: boolean,
  nodeEnv: string | undefined,
): void {
  if (!pspConfigured && nodeEnv === 'production') {
    throw new Error(
      'Refusing mock PSP in production — set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (docs/ENV.md)',
    );
  }
}
