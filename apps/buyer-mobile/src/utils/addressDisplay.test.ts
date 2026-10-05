import { describe, expect, it } from 'vitest';
import { composePinLabel, pinLines } from './addressDisplay';

describe('pinLines', () => {
  it('never renders a coordinate pair', () => {
    const lines = pinLines({ label: 'Home', citySlug: 'gurgaon' });
    expect(lines).toEqual({ title: 'Home', detail: 'gurgaon' });
    expect(`${lines.title} ${lines.detail}`).not.toMatch(/\d+\.\d{3}/);
    const bare = pinLines({ label: null, citySlug: null });
    expect(bare).toEqual({ title: 'Saved pin', detail: '' });
    expect(`${bare.title} ${bare.detail}`).not.toMatch(/\d+\.\d{3}/);
  });
});

describe('composePinLabel', () => {
  it('keeps line1 alone so the add flow still names the pin', () => {
    expect(composePinLabel('', 'E2E Test Pin')).toBe('E2E Test Pin');
  });

  it('keeps both texts in the one stored field', () => {
    expect(composePinLabel('Home', 'Sector 14')).toBe('Home — Sector 14');
  });
});
