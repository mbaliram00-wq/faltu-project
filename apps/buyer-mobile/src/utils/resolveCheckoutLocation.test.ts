import { describe, expect, it } from 'vitest';
import { resolveCheckoutLocation } from './resolveCheckoutLocation';

const current = { lat: 25.5941, lng: 85.1376, label: 'Current location — Main Road' };

describe('resolveCheckoutLocation', () => {
  it('uses the current GPS fix when there are no saved pins', () => {
    expect(resolveCheckoutLocation([], current)).toEqual({ ...current, source: 'current' });
  });

  it('never substitutes an unrelated first saved pin for current GPS', () => {
    const result = resolveCheckoutLocation(
      [{ id: 'saved-a', lat: 26.2, lng: 86.1, label: 'Home — Old address' }],
      current,
    );
    expect(result).toEqual({ ...current, source: 'current' });
  });

  it('keeps exact selected GPS coordinates when a nearby saved pin matches', () => {
    const result = resolveCheckoutLocation(
      [{ id: 'saved-a', lat: 25.59415, lng: 85.13762, label: 'Home — Main Road' }],
      current,
    );
    expect(result).toEqual({
      lat: current.lat, lng: current.lng, label: 'Home — Main Road',
      source: 'saved', id: 'saved-a',
    });
  });

  it('requires an explicit current selection instead of silently choosing a saved pin', () => {
    expect(resolveCheckoutLocation([{ id: 'saved-a', lat: 25.5, lng: 85.1, label: 'Home' }], null)).toBeNull();
  });

  it('rejects invalid or incomplete current coordinates', () => {
    expect(resolveCheckoutLocation([], { lat: 999, lng: 85 })).toBeNull();
    expect(resolveCheckoutLocation([], { lat: 25, lng: Number.NaN })).toBeNull();
    expect(resolveCheckoutLocation([], { lat: null as never, lng: 85 } as never)).toBeNull();
  });
});
