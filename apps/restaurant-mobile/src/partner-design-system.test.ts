import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('./ui.tsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('./auth-copy.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('restaurant partner mobile design system', () => {
  it('uses the shared Faltu light/dark palette, not a competitor palette', () => {
    expect(ui).toContain('useFaltuTheme({ dark })');
    expect(ui).not.toContain("palette: 'partner'");
    expect(auth).toContain("cta: '#0f766e'");
    expect(auth).not.toContain('#e8541f');
  });

  it('keeps compact buttons at 48dp minimum height', () => {
    expect(ui).toContain("btnCompact: { minHeight: 48");
  });

  it('shares the OS reduced-motion preference across local animation primitives', () => {
    expect(ui.match(/AccessibilityInfo\.isReduceMotionEnabled\(/g)).toHaveLength(1);
    expect(ui.match(/AccessibilityInfo\.addEventListener\('reduceMotionChanged'/g)).toHaveLength(1);
    expect(ui).toContain('if (active && !eventReceived) setReduce(value);');
    expect(ui).toContain('subscription.remove();');
    expect(ui).toContain('useContext(ReduceMotionCtx)');
    expect(ui).toContain('scale.stopAnimation();');
    expect(ui).toContain('return () => animation.stop();');
  });

  it('marks operational toast text as a polite Android live region', () => {
    const toast = ui.slice(ui.indexOf('export function Toast('), ui.indexOf('const styles = StyleSheet.create('));
    expect(toast).toContain('accessibilityLiveRegion="polite"');
    expect(toast).not.toContain('accessibilityLiveRegion="assertive"');
    expect(toast).toContain('>{message}</Text>');
  });

  it('keeps order filters, menu tabs and rating ranges at 44dp minimum height', () => {
    expect(app).toMatch(/minHeight: (4[4-9]|[5-9]\d),/);
    expect(app).toContain("fontSize: 11, fontWeight: '600', color: active ? colors.accent");
    expect(app).toContain('<SectionTitle>Staff</SectionTitle>');
  });

  it('keeps guided support topics, searchable history and safe load recovery', () => {
    expect(app).toContain('PARTNER_SUPPORT_TOPICS');
    expect(app).toContain('formatPartnerSupportSubject');
    expect(app).toContain('formatPartnerSupportMessage');
    expect(app).toContain('visibleStoreCases');
    expect(app).toContain('supportCaseFilter');
    expect(app).toContain('storeCasesScopeRef');
    expect(app).toContain('storeCasesLoadError');
    expect(app).toContain("t(lang, 'support.privacy')");
    expect(app).toContain('maxLength={1800}');
  });

  it('uses larger rounded information surfaces and readable KPI type', () => {
    expect(ui).toContain('borderRadius: radius.lg');
    expect(ui).toContain('minHeight: 76');
    expect(ui).toContain('fontSize: 22');
    expect(ui).toContain('minHeight: 48');
  });
});
