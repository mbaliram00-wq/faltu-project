/**
 * S2.18 — Rider KYC stepper: fixed step order + progress.
 */

export interface KycStep {
  id: string;
  title: string;
}

export const KYC_STEPS: readonly KycStep[] = [
  { id: 'id-proof', title: 'Government ID' },
  { id: 'address-proof', title: 'Address proof' },
  { id: 'bank-details', title: 'Bank details' },
  { id: 'training', title: 'Safety training' },
] as const;

export interface KycProgress {
  pct: number;
  stepIndex: number;
  nextStep: string | null;
  complete: boolean;
}

export function kycProgress(stepIndex: number): KycProgress {
  if (stepIndex < 0 || stepIndex >= KYC_STEPS.length) {
    throw new Error(`kyc step out of range: ${stepIndex}`);
  }
  const pct = Math.round(((stepIndex + 1) / KYC_STEPS.length) * 100);
  return {
    pct,
    stepIndex,
    nextStep: stepIndex + 1 < KYC_STEPS.length ? KYC_STEPS[stepIndex + 1]!.id : null,
    complete: stepIndex === KYC_STEPS.length - 1,
  };
}
