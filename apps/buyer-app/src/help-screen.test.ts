import { describe, it, expect } from 'vitest';
import { helpScreen, HELP_ITEMS } from './help-screen.js';

describe('help screen', () => {
  it('renders the four-item catalog in stable order (WCAG 2.2 consistent help)', () => {
    const v = helpScreen();
    expect(v.items.map((i) => i.id)).toEqual(['faq', 'contact', 'safety', 'legal']);
    expect(v.items).toEqual(HELP_ITEMS);
  });

  it('every item carries a statusText for the live region', () => {
    for (const item of HELP_ITEMS) {
      expect(item.statusText.length).toBeGreaterThan(0);
    }
  });
});
