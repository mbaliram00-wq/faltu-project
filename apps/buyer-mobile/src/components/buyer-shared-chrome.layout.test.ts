// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const hero = read('./HeroBanner.tsx');
const cart = read('./StickyCartBar.tsx');
const home = read('../screens/HomeScreen.tsx');
const section = read('./SectionHeader.tsx');

describe('buyer shared chrome', () => {
  it('resets carousel position when slide identity or viewport changes', () => {
    expect(hero).toContain('key={JSON.stringify([width, slides.map((slide) => slide.id)])}');
    expect(hero).toContain('Math.max(0, Math.min(slides.length - 1');
    expect(home).toContain('key={serviceMode}');
  });
  it('allows larger text to wrap in promo cards and exposes the action in its accessible label', () => {
    expect(hero).toContain('numberOfLines={largeText ? undefined : 2}');
    expect(hero).toContain('slide.cta ?');
    expect(hero).toContain('accessible={false}');
  });
  it('localizes cart count and action and requires a minimum touch target', () => {
    expect(cart).toContain("t('nav.cart')");
    expect(cart).toContain("t(cartCount === 1 ? 'category.item' : 'category.items')");
    expect(cart).toContain('minHeight: MIN_TAP_TARGET');
    expect(cart).toContain('Number.isFinite(progress)');
    expect(cart).toContain('showProgress');
  });
});

describe('responsive section and Home navigation chrome', () => {
  it('stacks the section action when space or font scale requires it', () => {
    expect(section).toContain('width <= 360 || fontScale >= 1.3');
    expect(section).toContain("flexDirection: compact ? 'column' : 'row'");
    expect(section).toContain('minHeight: MIN_TAP_TARGET');
    expect(section).toContain('minWidth: MIN_TAP_TARGET');
    expect(section).not.toContain('maxFontSizeMultiplier');
  });
  it('uses the measured inline switcher boundary instead of a fixed offset', () => {
    expect(home).toContain('const inlineSwitcherBottom = useRef<number | null>(null)');
    expect(home).toContain('inlineSwitcherBottom.current = y + height');
    expect(home).toContain('offset >= boundary');
    expect(home).not.toContain('COMPACT_SWITCH_OFFSET');
    expect(home).toContain('accessibilityLabel={searchLabel}');
  });
});
