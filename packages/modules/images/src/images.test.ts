import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  pickVariant,
  cdnVariantUrl,
  srcset,
  decodeImageUpload,
  sniffImageContentType,
  cacheControl,
  ImageService,
  memImagesKv,
  storeImage,
  diskImageStorage,
  IMAGE_UUID_RE,
  VARIANT_LADDER,
  type ImageStorage,
} from './index.js';

const CDN = { baseUrl: 'https://cdn.faltu.app' };

describe('public image upload validation', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = Buffer.from('RIFF0000WEBP');

  it('sniffs only the supported raster signatures', () => {
    expect(sniffImageContentType(jpeg)).toBe('image/jpeg');
    expect(sniffImageContentType(png)).toBe('image/png');
    expect(sniffImageContentType(webp)).toBe('image/webp');
    expect(sniffImageContentType(Buffer.from('<svg></svg>'))).toBeNull();
    expect(sniffImageContentType(Buffer.from('<html></html>'))).toBeNull();
  });

  it('decodes canonical image base64 and infers the MIME when omitted', () => {
    expect(decodeImageUpload(jpeg.toString('base64'))).toEqual({
      bytes: jpeg,
      contentType: 'image/jpeg',
    });
  });

  it('rejects MIME spoofing, active formats and non-canonical base64', () => {
    expect(decodeImageUpload(jpeg.toString('base64'), 'text/html')).toBeNull();
    expect(decodeImageUpload(jpeg.toString('base64'), '')).toBeNull();
    expect(decodeImageUpload(jpeg.toString('base64'), 123)).toBeNull();
    expect(decodeImageUpload(jpeg.toString('base64'), null)).toBeNull();
    expect(decodeImageUpload(Buffer.from('<svg></svg>').toString('base64'), 'image/svg+xml')).toBeNull();
    expect(decodeImageUpload('Zh==', 'image/jpeg')).toBeNull();
    expect(decodeImageUpload(Buffer.from('<!doctype html>').toString('base64'), 'image/png')).toBeNull();
  });
});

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

function memImageStorage(): ImageStorage {
  const store = new Map<string, Buffer>();
  return {
    async put(id, buf) {
      store.set(id, Buffer.from(buf));
    },
    async get(id) {
      return store.get(id) ?? null;
    },
  };
}

describe('storeImage', () => {
  it('passthrough without encoder keeps bytes as-is (webp false)', async () => {
    const kv = memImagesKv();
    const storage = memImageStorage();
    const input = Buffer.from('png-bytes');
    const { url, id, webp } = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: input, productId: 'p1', contentType: 'image/png' },
    );
    expect(webp).toBe(false);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(url).toBe(`https://cdn.faltu.app/images/${id}`);
    expect(await storage.get(id)).toEqual(input);
    const record = await kv.get(`faltu:img:${id}`);
    expect(JSON.parse(record!)).toMatchObject({ productId: 'p1', webp: false, contentType: 'image/png' });
  });

  it('encoder path transforms bytes and marks webp true', async () => {
    const kv = memImagesKv();
    const storage = memImageStorage();
    const { webp, id } = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app', encoder: async (buf) => Buffer.from(`webp:${buf.toString()}`) },
      { bytes: Buffer.from('raw') },
    );
    expect(webp).toBe(true);
    expect((await storage.get(id))?.toString()).toBe('webp:raw');
  });

  it('roundtrip: getRecord + stored bytes serve the upload', async () => {
    const kv = memImagesKv();
    const storage = memImageStorage();
    const svc = new ImageService(kv, CDN);
    const { id } = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app', encoder: async () => Buffer.from('webp-bytes') },
      { bytes: Buffer.from('raw') },
    );
    const record = await svc.getRecord(id);
    expect(record?.webp).toBe(true);
    expect(await storage.get(id)).toEqual(Buffer.from('webp-bytes'));
  });

  it('unknown id resolves to no record and no bytes', async () => {
    const kv = memImagesKv();
    const storage = memImageStorage();
    const svc = new ImageService(kv, CDN);
    expect(await svc.getRecord('missing')).toBeNull();
    expect(await storage.get('missing')).toBeNull();
  });
});

describe('diskImageStorage', () => {
  it('rejects traversal and malformed ids on read/write', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'faltu-img-'));
    try {
      const storage = diskImageStorage(tmp);
      expect(await storage.get('../etc/passwd')).toBeNull();
      await expect(storage.put('../evil', Buffer.from('x'))).rejects.toThrow();
      expect(IMAGE_UUID_RE.test('not-a-uuid')).toBe(false);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
