// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(path.join(import.meta.dirname, './ServiceSwitcher.tsx'), 'utf8');

describe('service switch accessibility contract', () => {
  it('reports the same disabled state to touch and assistive technology', () => {
    expect(source).toContain('const disabled = !enabled || loading');
    expect(source).toContain('disabled={disabled}');
    expect(source).toContain('accessibilityState={{ selected: isActive, disabled, busy: loading }}');
    expect(source).toContain('opacity: disabled ? DISABLED_OPACITY : 1');
  });

  it('preserves both service labels and touch targets', () => {
    expect(source).toContain("t(opt.key === 'food' ? 'service.food' : 'service.grocery')");
    expect(source).toContain('pillFull: { flex: 1, minHeight: MIN_TAP_TARGET');
    expect(source).toContain('pillCompact: { minHeight: MIN_TAP_TARGET');
  });
});
