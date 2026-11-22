// Source-contract test: keeps Bhojpuri disclosure and review wiring visible in SearchScreen.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'SearchScreen.tsx'), 'utf8');

describe('buyer voice-search locale disclosure', () => {
  it('resolves the selected locale and configures transcript review', () => {
    expect(source).toContain('const voiceLocale = resolveVoiceLocale(locale);');
    expect(source).toContain('lang: voiceLocale.recognizerLocale');
    expect(source).toContain('confirmBeforeCommit: voiceLocale.requiresTranscriptReview');
  });

  it('renders an accessible disclosure when the recognizer is a locale fallback', () => {
    expect(source).toContain('testID="voice-locale-disclosure"');
    expect(source).toContain("t('search.bhojpuriFallbackDisclosure')");
    expect(source).toContain("t('search.voiceErrorMic')");
  });

  it('asks the buyer to review and explicitly use the Bhojpuri transcript', () => {
    expect(source).toContain("t('search.reviewTranscript')");
    expect(source).toContain("voice.state.requiresReview ? t('search.useText') : t('search.searchAnyway')");
  });
});
