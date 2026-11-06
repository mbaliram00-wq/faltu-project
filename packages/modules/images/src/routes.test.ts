import express from 'express';
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ImageService,
  memImagesKv,
  storeImage,
  type ImageStorage,
} from './index.js';
import { imageRoutes } from './routes.js';

const PUBLIC_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('imageRoutes public/private boundary', () => {
  let server: Server;
  let baseUrl: string;
  let service: ImageService;
  let storage: ImageStorage;
  let files: Map<string, Buffer>;
  let legacyPrivateIds: Set<string>;
  let storageReads: number;

  beforeEach(async () => {
    const kv = memImagesKv();
    files = new Map<string, Buffer>();
    legacyPrivateIds = new Set<string>();
    storageReads = 0;
    storage = {
      async put(id, bytes) {
        files.set(id, Buffer.from(bytes));
      },
      async get(id) {
        storageReads += 1;
        return files.get(id) ?? null;
      },
    };
    service = new ImageService(kv, { baseUrl: 'https://cdn.faltu.app' });

    const app = express();
    app.use((req, _res, next) => {
      Object.assign(req, { user: { sub: 'admin-1', role: 'admin' } });
      next();
    });
    app.use('/images', imageRoutes({
      service,
      storage,
      baseUrl: 'https://cdn.faltu.app',
      isLegacyPrivateProof: async (id) => legacyPrivateIds.has(id),
      placeholder: (productId) => ({
        svg: `<svg><text>${productId}</text></svg>`,
        etag: '"placeholder-etag"',
      }),
    }));
    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP address');
    baseUrl = `http://127.0.0.1:${address.port}/images`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  async function upload(bytes: Buffer, contentType?: string): Promise<Response> {
    return fetch(`${baseUrl}/upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        data: bytes.toString('base64'),
        ...(contentType ? { contentType } : {}),
      }),
    });
  }

  it('refuses to mount without a legacy delivery-proof privacy resolver', () => {
    expect(() => imageRoutes({
      service,
      storage,
      baseUrl: 'https://cdn.faltu.app',
    } as Parameters<typeof imageRoutes>[0])).toThrow('imageRoutes requires isLegacyPrivateProof');
  });

  it('serves a public catalog image using sniffed MIME and safe cache headers', async () => {
    const stored = await storeImage(
      { kv: service.kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: PUBLIC_BYTES, productId: 'catalog-product' },
    );

    const response = await fetch(`${baseUrl}/${stored.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(response.headers.get('content-type')).toContain('image/jpeg');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PUBLIC_BYTES);
  });

  it('derives public response MIME from bytes instead of stored upload metadata', async () => {
    const stored = await storeImage(
      { kv: service.kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: PUBLIC_BYTES, productId: 'catalog-product', contentType: 'text/html' },
    );

    const response = await fetch(`${baseUrl}/${stored.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/jpeg');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('does not serve HTML/SVG or unknown bytes when metadata claims an image MIME', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    await storage.put(id, Buffer.from('<svg><script>alert(1)</script></svg>'));
    await service.kv.set(`faltu:img:${id}`, JSON.stringify({
      productId: 'catalog-product',
      webp: false,
      createdAt: new Date().toISOString(),
      contentType: 'image/png',
    }));

    const response = await fetch(`${baseUrl}/${id}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('never serves an image marked private through the public route', async () => {
    const stored = await storeImage(
      { kv: service.kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: PUBLIC_BYTES, productId: 'order-123', private: true },
    );

    expect((await service.getRecord(stored.id))?.private).toBe(true);
    const readsBefore = storageReads;
    const response = await fetch(`${baseUrl}/${stored.id}`);
    expect(response.status).toBe(404);
    expect(storageReads).toBe(readsBefore);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('blocks historical proof images identified by the proof lookup', async () => {
    const stored = await storeImage(
      { kv: service.kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: PUBLIC_BYTES, productId: 'historical-order' },
    );
    legacyPrivateIds.add(stored.id);
    const readsBefore = storageReads;

    const response = await fetch(`${baseUrl}/${stored.id}`);
    expect(response.status).toBe(404);
    expect(storageReads).toBe(readsBefore);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('fails closed when stored bytes have no metadata record', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await storage.put(id, PUBLIC_BYTES);

    const response = await fetch(`${baseUrl}/${id}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('continues to serve generated placeholders when no stored image exists', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    const response = await fetch(`${baseUrl}/${id}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/svg+xml');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(await response.text()).toContain(id);
  });

  it('accepts a supported raster upload and serves the validated bytes', async () => {
    const response = await upload(PUBLIC_BYTES, 'image/jpeg');
    expect(response.status).toBe(201);
    const stored = await response.json() as { id: string };
    const served = await fetch(`${baseUrl}/${stored.id}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toContain('image/jpeg');
    expect(Buffer.from(await served.arrayBuffer())).toEqual(PUBLIC_BYTES);
  });

  it('rejects SVG, documents and mismatched declared MIME at upload', async () => {
    const svg = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml');
    const pdf = await upload(Buffer.from('%PDF-1.7 private-document'), 'image/png');
    const mismatch = await upload(PUBLIC_BYTES, 'image/png');
    expect(svg.status).toBe(400);
    expect(pdf.status).toBe(400);
    expect(mismatch.status).toBe(400);
  });
});
