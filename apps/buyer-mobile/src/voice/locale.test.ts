import { describe, expect, it } from 'vitest';
import { resolveVoiceLocale } from './locale';

describe('resolveVoiceLocale', () => {
  it('uses English India recognition for the default and unknown locales', () => {
    expect(resolveVoiceLocale('en')).toEqual({
      recognizerLocale: 'en-IN',
      requiresTranscriptReview: false,
      disclosure: null,
    });
    expect(resolveVoiceLocale('ur').recognizerLocale).toBe('en-IN');
  });

  it('uses Hindi India recognition for Hindi without forcing review', () => {
    expect(resolveVoiceLocale('hi')).toEqual({
      recognizerLocale: 'hi-IN',
      requiresTranscriptReview: false,
      disclosure: null,
    });
  });

  it('discloses Hindi fallback and requires transcript review for Bhojpuri', () => {
    const config = resolveVoiceLocale('bho');
    expect(config.recognizerLocale).toBe('hi-IN');
    expect(config.requiresTranscriptReview).toBe(true);
    expect(config.disclosure).toMatch(/Hindi \(India\) speech recognition/);
    expect(config.disclosure).toMatch(/review the transcript before searching/);
  });
});
