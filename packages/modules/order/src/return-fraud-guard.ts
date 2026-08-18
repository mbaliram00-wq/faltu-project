import type { ReturnPhotoVerdictValue } from './returnforensics.js';

/** D.1 — Return fraud guard. NRF: ~10% of returns fraudulent; GenAI makes
 *  fake claims easier. Auto-approve only cheap genuine claims; escalate the
 *  rest; blacklist repeat offenders (3+ past fraud events). */

export const AUTO_APPROVE_PAISA = 200_00; // ₹200
export const BLACKLIST_FRAUD_COUNT = 3;

export type ReturnGuardAction = 'auto_approve' | 'human_review' | 'reject';

/** minimum forensics confidence to trust a genuine verdict for auto-approve */
export const AUTO_APPROVE_MIN_CONFIDENCE = 0.8;

export interface ReturnGuardInput {
  verdict: ReturnPhotoVerdictValue;
  confidence: number;
  claimPaisa: number;
  /** fraud events already recorded for this buyer */
  buyerFraudCount: number;
}

export interface ReturnGuardOutput {
  action: ReturnGuardAction;
  blacklisted: boolean;
  reason: string;
}

export function returnFraudGuard(input: ReturnGuardInput): ReturnGuardOutput {
  const blacklisted = input.buyerFraudCount >= BLACKLIST_FRAUD_COUNT;
  if (input.verdict === 'fake_claim') {
    return { action: 'reject', blacklisted, reason: 'forensics: fake claim' };
  }
  if (blacklisted) {
    return { action: 'human_review', blacklisted, reason: 'buyer blacklisted' };
  }
  if (input.claimPaisa <= 0) {
    return { action: 'human_review', blacklisted, reason: 'non-positive claim amount' };
  }
  if (
    input.verdict === 'genuine' &&
    input.confidence >= AUTO_APPROVE_MIN_CONFIDENCE &&
    input.claimPaisa <= AUTO_APPROVE_PAISA
  ) {
    return { action: 'auto_approve', blacklisted, reason: 'genuine under auto-approve threshold' };
  }
  return { action: 'human_review', blacklisted, reason: `claim needs eyes (${input.verdict})` };
}
