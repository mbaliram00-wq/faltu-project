import { describe, expect, it } from 'vitest';
import { imgSrc, storeCuisine, storeRating } from './media';

describe('media helpers', () => {
  it('prefixes relative image urls', () => {
    expect(imgSrc('/img/a.png')).toMatch(/\/img\/a\.png$/);
    expect(imgSrc('https://cdn.example/x.jpg')).toBe('https://cdn.example/x.jpg');
    expect(imgSrc(null)).toBeNull();
  });

  it('reads nested store rating', () => {
    expect(storeRating({ rating: 4.2 })).toBe(4.2);
    expect(storeRating({ rating: { average: 4.5, count: 3 } })).toBe(4.5);
    expect(storeRating({ rating: { average: 4.5, count: 0 } })).toBeNull();
    expect(storeRating({ rating: 0 })).toBeNull();
  });

  it('joins cuisine arrays', () => {
    expect(storeCuisine({ cuisine: ['North Indian', 'Chinese'] })).toBe('North Indian, Chinese');
    expect(storeCuisine({ cuisine: 'Thai' })).toBe('Thai');
  });
});
