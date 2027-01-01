// Source-contract test for OTP accessibility, localisation and compact layout.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './AuthScreen.tsx'), 'utf8');

describe('auth screen accessibility and localisation', () => {
  it('uses one accessible OTP input and hides decorative cells from assistive tech', () => {
    expect(source).toContain("accessibilityLabel={t('auth.otpLabel')}");
    expect(source).toContain("accessibilityHint={t('auth.otpShort')}");
    expect(source).toContain('testID="auth-otp-input"');
    expect(source).toContain('accessibilityElementsHidden');
    expect(source).toContain('importantForAccessibility="no-hide-descendants"');
    expect(source).toContain('pointerEvents="none"');
    expect(source).not.toContain('OTP digit');
    expect(source).not.toContain('<TouchableOpacity\n                    key={i}');
  });

  it('keeps OTP cells at 48dp height and fits compact widths', () => {
    expect(source).toContain('const { width } = useWindowDimensions();');
    expect(source).toContain('const compact = width < 360;');
    expect(source).toContain('padding: compact ? 16 : 24');
    expect(source).toContain('flex: 1, height: 48, maxWidth: 48');
    expect(source).not.toContain('aspectRatio: 1');
  });

  it('localises legal copy and resend countdown without hardcoded suffixes', () => {
    expect(source).toContain("<Text style={styles.legal}>{t('auth.legal')}</Text>");
    expect(source).toContain("t('auth.resendInSeconds').replace('{seconds}', String(cooldown))");
    expect(source).not.toContain('Terms of Service');
    expect(source).not.toContain('${cooldown}s');
  });
});
