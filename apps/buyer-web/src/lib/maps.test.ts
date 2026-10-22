import { describe, expect, it } from 'vitest';
import { osmRiderMapUrl } from './maps';

describe('osmRiderMapUrl', () => {
  it('centers the bbox on the rider and pins it', () => {
    const url = osmRiderMapUrl(28.4595, 77.0266);
    expect(url).toContain('marker=28.45950,77.02660');
    expect(url).toContain('bbox=77.01660,28.44950,77.03660,28.46950');
    expect(url).toContain('layer=mapnik');
  });

  it('refuses garbage fixes instead of embedding a broken URL', () => {
    expect(osmRiderMapUrl(Number.NaN, 0)).toBe('');
    expect(osmRiderMapUrl(95, 0)).toBe('');
    expect(osmRiderMapUrl(0, 181)).toBe('');
  });
});
