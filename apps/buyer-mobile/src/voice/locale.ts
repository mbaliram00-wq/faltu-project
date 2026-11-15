export interface VoiceLocaleConfig {
  recognizerLocale: 'en-IN' | 'hi-IN';
  requiresTranscriptReview: boolean;
  disclosure: string | null;
}

/**
 * Resolve app locale to the speech recognizer locale actually supported by the
 * current native adapter. Bhojpuri currently falls back to Hindi (India); it
 * is not a Bhojpuri-specific ASR model, so every transcript must be reviewed.
 */
export function resolveVoiceLocale(locale: string): VoiceLocaleConfig {
  if (locale === 'bho') {
    return {
      recognizerLocale: 'hi-IN',
      requiresTranscriptReview: true,
      disclosure:
        'Bhojpuri voice search currently uses Hindi (India) speech recognition on this device. Results may vary; review the transcript before searching.',
    };
  }

  if (locale === 'hi') {
    return {
      recognizerLocale: 'hi-IN',
      requiresTranscriptReview: false,
      disclosure: null,
    };
  }

  return {
    recognizerLocale: 'en-IN',
    requiresTranscriptReview: false,
    disclosure: null,
  };
}
