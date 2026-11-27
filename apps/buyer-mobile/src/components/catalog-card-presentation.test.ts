// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const photo = read('./CatalogPhoto.tsx');
const tile = read('./ProductTile.tsx');
const row = read('./ProductCard.tsx');
const restaurant = read('./RestaurantCard.tsx');

describe('catalog card presentation', () => {
  it('falls back once on photo failure and resets when source identity changes', () => {
    expect(photo).toContain('key={props.uri}');
    expect(photo).toContain('if (failed) return fallback;');
    expect(photo).toContain('onError={() => setFailed(true)}');
    for (const source of [tile, row, restaurant]) {
      expect(source).toContain('<CatalogPhoto');
      expect(source).toContain('fallback={photoFallback}');
      expect(source).toContain('isPlaceholderImage(');
    }
  });

  it('allows restaurant rows to grow without shrinking the photo or text', () => {
    expect(restaurant).toContain('minHeight: 108');
    expect(restaurant).not.toContain("height: '100%'");
    expect(restaurant).toContain('numberOfLines={largeText ? undefined : 2}');
  });

  it('keeps localized favorite controls reachable on product tiles', () => {
    expect(tile).toContain('width: MIN_TAP_TARGET');
    expect(tile).toContain('height: MIN_TAP_TARGET');
    expect(tile).toContain("t(isFavorite ? 'product.unsaveName' : 'product.saveName')");
    expect(tile).toContain('pointerEvents="none"');
  });
});
