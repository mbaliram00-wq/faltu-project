/**
 * S1.12 — haptic + voice confirm on barcode scan: a decode triggers a medium
 * impact (Haptics.impactAsync(Medium)) and TTS reads back the line for a tap
 * or voice "Yes" confirmation. Mismatched scans are never confirmable.
 */
export const CANNOT_CONFIRM_REASON = 'scan_does_not_match_pick_item';

export interface ScanConfirmInput {
  name: string;
  quantity: number;
  /** The item the picker is currently expected to pick. */
  expectedName?: string;
}

export interface ScanConfirmResult {
  ok: boolean;
  /** TTS phrase, or null when the scan must not be confirmed. */
  phrase: string | null;
  reason: string | null;
  haptic: 'impact-medium' | null;
}

export function scanConfirm(input: ScanConfirmInput): ScanConfirmResult {
  if (input.expectedName !== undefined && input.expectedName !== input.name) {
    return { ok: false, phrase: null, reason: CANNOT_CONFIRM_REASON, haptic: null };
  }
  return {
    ok: true,
    phrase: `Confirm: ${input.quantity} × ${input.name}`,
    reason: null,
    haptic: 'impact-medium',
  };
}