import { describe, expect, it, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import {
  ImageService,
  imageRoutes,
  memImagesKv,
  storeImage,
  type ImageStorage,
} from './index.js';

function memoryStorage(): ImageStorage {
  const rows = new Map<string, Buffer>();
  return {
    async put(id, bytes) {
      rows.set(id, Buffer.from(bytes));
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
  };
}

describe('public image route privacy boundary', () => {
  const kv = memImagesKv();
  const storage = memoryStorage();
  const service = new ImageService(kv, { baseUrl: 'https://cdn.faltu.app' });
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { user: { sub: 'admin-1', role: 'admin' } });
    next();
  });
  app.use('/images', imageRoutes({ service, storage, baseUrl: 'https://cdn.faltu.app' }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/images`;

  afterAll(() => {
    server.close();
  });

  async function upload(bytes: Buffer, contentType?: string): Promise<Response> {
    return fetch(`${base}/upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        data: bytes.toString('base64'),
        ...(contentType ? { contentType } : {}),
      }),
    });
  }

  it('keeps private proof bytes out of the public image endpoint', async () => {
    const stored = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: Buffer.from('private-proof'), productId: 'order-1', contentType: 'image/jpeg', private: true },
    );
    const response = await fetch(`${base}/${stored.id}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('continues to serve public catalog images with sniffed MIME and safe headers', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const stored = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes, productId: 'product-1', contentType: 'image/png' },
    );
    const response = await fetch(`${base}/${stored.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/png');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });

  it('accepts a supported raster upload and serves the validated stored bytes', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const response = await upload(bytes, 'image/jpeg');
    expect(response.status).toBe(201);
    const stored = await response.json() as { id: string };
    const served = await fetch(`${base}/${stored.id}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toContain('image/jpeg');
    expect(Buffer.from(await served.arrayBuffer())).toEqual(bytes);
  });

  it('rejects SVG, documents and MIME spoofing at the public upload boundary', async () => {
    const svg = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml');
    const pdf = await upload(Buffer.from('%PDF-1.7 private-document'), 'image/png');
    const mismatch = await upload(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'image/jpeg',
    );
    expect(svg.status).toBe(400);
    expect(pdf.status).toBe(400);
    expect(mismatch.status).toBe(400);
  });

  it('refuses non-raster bytes from legacy or manually-created public records', async () => {
    const stored = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: Buffer.from('%PDF-1.7 private-document'), productId: 'legacy-record', contentType: 'image/png' },
    );
    const response = await fetch(`${base}/${stored.id}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
