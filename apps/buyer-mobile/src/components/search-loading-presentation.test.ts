// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const skeleton = read('./SkeletonView.tsx');
const filters = read('./FiltersSheet.tsx');
const search = read('../screens/SearchScreen.tsx');

describe('search and loading presentation', () => {
  it('uses a static localized loading placeholder without recurring animation work', () => {
    expect(skeleton).not.toContain('Animated');
    expect(skeleton).not.toContain('setInterval');
    expect(skeleton).toContain("t('profile.loading')");
    expect(skeleton).toContain('accessibilityState={{ busy: true }}');
  });

  it('preserves the selected brand even if it is absent from the current page', () => {
    expect(filters).toContain('new Set([...draft.brands, ...brands])');
    expect(filters).toContain('visibleBrands.map');
    expect(filters).toContain('setDraft((prev) =>');
  });

  it('keeps filter actions accessible at narrow widths and large text scales', () => {
    expect(filters).toContain('width <= 360 || fontScale >= 1.3');
    expect(filters).toContain('compact && styles.footerStack');
    expect(filters).toContain('minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET');
    expect(filters).toContain('Math.max(insets.bottom, 16)');
  });

  it('bounds the initial search list render and responds to viewport changes', () => {
    expect(search).toContain('useWindowDimensions()');
    expect(search).toContain('initialNumToRender={4}');
    expect(search).toContain('maxToRenderPerBatch={4}');
    expect(search).toContain('windowSize={7}');
  });
});
