import { describe, it, expect } from 'vitest';
import {
  pickVariant,
  cdnVariantUrl,
  srcset,
  cacheControl,
  ImageService,
  memImagesKv,
  VARIANT_LADDER,
} from './index.js';

const CDN = { baseUrl: 'https://cdn.faltu.app' };

describe('variant ladder', () => {
  it('picks closest-at-or-below target', () => {
    expect(pickVariant(200, VARIANT_LADDER).width).toBe(160);
    expect(pickVariant(320, VARIANT_LADDER).width).toBe(320);
    expect(pickVariant(1000, VARIANT_LADDER).width).toBe(640);
    expect(pickVariant(5000, VARIANT_LADDER).width).toBe(1024);
  });
});

describe('cdn urls', () => {
  it('builds versioned variant url', () => {
    expect(cdnVariantUrl(CDN, 'p1', 'abc123', { width: 320, format: 'webp', quality: 75 })).toBe(
      'https://cdn.faltu.app/products/p1/abc123/320.webp',
    );
  });

  it('srcset covers the ladder', () => {
    const s = srcset(CDN, 'p1', 'v1');
    expect(s).toContain('160w');
    expect(s).toContain('1024w');
    expect(s.split(', ')).toHaveLength(VARIANT_LADDER.length);
  });

  it('cache header is immutable + swr', () => {
    expect(cacheControl('v1')).toContain('immutable');
    expect(cacheControl('v1')).toContain('max-age=31536000');
  });
});

describe('ImageService', () => {
  it('stores meta and serves aspect box', async () => {
    const kv = memImagesKv();
    const svc = new ImageService(kv, CDN);
    await svc.upsertMeta({ productId: 'p1', url: '/img/p1.jpg', width: 800, height: 600, version: 'h1' });
    expect(await svc.aspectBox('p1')).toEqual({ width: 800, height: 600 });
    expect(await svc.aspectBox('ghost')).toBeNull();
    const meta = await svc.getMeta('p1');
    expect(meta?.version).toBe('h1');
  });
});
