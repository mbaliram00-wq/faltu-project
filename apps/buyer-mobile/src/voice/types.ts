/**
 * Voice session types — single-status state machine (no boolean soup).
 *
 * Partial transcripts live in `partial` and NEVER submit; only a final
 * transcript does. Low-confidence finals park in `low_confidence` with
 * the text visible for edit/retry — never a silent search.
 */

export type VoiceStatus =
  | 'idle'
  | 'requesting_permission'
  | 'denied'
  | 'starting'
  | 'listening'
  | 'finalizing'
  | 'low_confidence'
  | 'cancelled'
  | 'error';

export type VoiceErrorCode =
  | 'no-speech'
  | 'speech-timeout'
  | 'not-allowed'
  | 'language-not-supported'
  | 'network'
  | 'service-not-allowed'
  | 'busy'
  | 'aborted'
  | 'nomatch'
  | 'unknown';

export interface VoiceState {
  status: VoiceStatus;
  /** Live interim transcript — display only, never submitted. */
  partial: string;
  /** Committed final transcript (shown for edit/search/retry). */
  finalText: string;
  errorKind: VoiceErrorCode | null;
  /** True when the selected locale requires human confirmation before search. */
  requiresReview?: boolean;
}

export const IDLE_VOICE: VoiceState = {
  status: 'idle',
  partial: '',
  finalText: '',
  errorKind: null,
  requiresReview: false,
};

/** Statuses where the listening overlay is visible. */
export function overlayVisible(status: VoiceStatus): boolean {
  return (
    status === 'requesting_permission' ||
    status === 'starting' ||
    status === 'listening' ||
    status === 'finalizing' ||
    status === 'low_confidence' ||
    status === 'denied' ||
    status === 'error'
  );
}

/** Below this a final transcript is not auto-submitted (spec: low → confirm). */
export const LOW_CONFIDENCE = 0.5;
