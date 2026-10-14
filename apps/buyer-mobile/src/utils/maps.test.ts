import { describe, expect, it } from 'vitest';
import { riderMapsUrl } from './maps';

describe('riderMapsUrl', () => {
  it('uses geo: on Android', () => {
    expect(riderMapsUrl(28.4595, 77.0266, 'android')).toBe('geo:28.4595,77.0266?q=28.4595,77.0266');
  });

  it('uses Apple Maps on iOS', () => {
    expect(riderMapsUrl(28.4595, 77.0266, 'ios')).toBe('maps://?daddr=28.4595,77.0266');
  });

  it('uses Google Maps web elsewhere', () => {
    expect(riderMapsUrl(28.46, 77.03, 'web')).toBe(
      'https://www.google.com/maps/search/?api=1&query=28.46,77.03',
    );
  });
});
