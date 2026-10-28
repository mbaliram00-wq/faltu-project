import { describe, it, expect } from 'vitest';
import { CATEGORY_COLORS, categoryColor, placeholderSvg, placeholderEtag } from './placeholder-image.js';

describe('placeholder-image', () => {
  it('categoryColor returns named color, deterministic hash fallback, null default', () => {
    expect(CATEGORY_COLORS['Dairy']).toBe('#f5e6c8');
    expect(categoryColor(null)).toBe('#e8e4f2');
    expect(categoryColor('Anything')).toBe(categoryColor('Anything'));
    expect(['#e8e4f2', '#e4f2e8', '#f2e4e4', '#f2efe4']).toContain(categoryColor('Fresh Produce'));
  });

  it('placeholderSvg embeds name (truncated to 40) and category color', () => {
    const svg = placeholderSvg('A'.repeat(60), 'Dairy');
    expect(svg).toContain('fill="#f5e6c8"');
    expect(svg).toContain('A'.repeat(40));
    expect(svg).not.toContain('A'.repeat(41));
    expect(svg).toContain('>Dairy</text>');
  });

  it('placeholderSvg escapes nothing but keeps shape for null category', () => {
    const svg = placeholderSvg('Milk', null);
    expect(svg).toContain('fill="#e8e4f2"');
    expect(svg).toContain('>Milk</text>');
  });

  it('placeholderSvg escapes markup in name and category', () => {
    const svg = placeholderSvg('<script>alert(1)</script>', 'Dairy" onload="x');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&quot;');
  });

  it('placeholderEtag is stable per id/name/category and changes with them', () => {
    const a = placeholderEtag('p1', 'Milk', 'Dairy');
    expect(a).toBe(placeholderEtag('p1', 'Milk', 'Dairy'));
    expect(a).not.toBe(placeholderEtag('p2', 'Milk', 'Dairy'));
    expect(a).not.toBe(placeholderEtag('p1', 'Milk', null));
  });
});