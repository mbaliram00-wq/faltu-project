import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PrivacyScreen.tsx'), 'utf8');

describe('privacy screen read truthfulness', () => {
  it('keeps sessions, passkeys and history on independent request/error paths', () => {
    expect(source).toContain('await api.listSessions()');
    expect(source).toContain('await api.listCredentials()');
    expect(source).toContain('await api.loginHistory()');
    expect(source).toContain('setSessionsError(errorMessage(e))');
    expect(source).toContain('setKeysError(errorMessage(e))');
    expect(source).toContain('setHistoryError(errorMessage(e))');
  });
  it('renders section retry controls instead of mapping failed reads to successful empty arrays', () => {
    expect(source).toContain('privacy-retry-sessions');
    expect(source).toContain('privacy-retry-keys');
    expect(source).toContain('privacy-retry-history');
    expect(source).not.toContain("s.status === 'fulfilled' ? s.value.filter((row) => !row.revoked) : []");
    expect(source).not.toContain("c.status === 'fulfilled' ? c.value : []");
    expect(source).not.toContain("h.status === 'fulfilled' ? h.value.slice(0, 8) : []");
  });
});
