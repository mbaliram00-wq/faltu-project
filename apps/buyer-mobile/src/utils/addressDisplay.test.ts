import { describe, expect, it } from 'vitest';
import { composePinLabel, pinLines, MAX_PIN_LABEL_LEN } from './addressDisplay';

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

describe('pinLines saved address labels', () => {
  it('separates a stable Home title from the saved locality and landmark detail', () => {
    const lines = pinLines({
      label: 'Home — House 12, Sector 29 Extension, Near Community Park, Block C, Gurgaon',
      citySlug: 'gurgaon',
    });
    expect(lines).toEqual({
      title: 'Home',
      detail: 'House 12, Sector 29 Extension, Near Community Park, Block C, Gurgaon · gurgaon',
    });
  });

  it('preserves a custom title when no detail delimiter is stored', () => {
    expect(pinLines({ label: 'Office', citySlug: 'patna' })).toEqual({
      title: 'Office',
      detail: 'patna',
    });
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


describe('Bihar address details', () => {
  it('keeps village, tola, landmark, block, district and PIN code in the saved label', () => {
    expect(composePinLabel('Home', 'House 12', {
      locality: 'Rampur Tola',
      landmark: 'Primary School',
      block: 'Dighwara',
      district: 'Saran',
      pincode: '841207',
    })).toBe('Home — House 12, Rampur Tola, Near Primary School, Dighwara, Saran, 841207');
  });

  it('keeps the saved pin label within the backend limit', () => {
    expect(MAX_PIN_LABEL_LEN).toBe(240);
    expect(composePinLabel('H'.repeat(300), 'A'.repeat(300))).toHaveLength(240);
  });

  it('preserves a supplied PIN code when long locality text is truncated', () => {
    const label = composePinLabel('Home', 'H'.repeat(160), {
      locality: 'L'.repeat(100),
      district: 'D'.repeat(60),
      pincode: '841207',
    });
    expect(label).toHaveLength(240);
    expect(label.endsWith(', 841207')).toBe(true);
  });
});
