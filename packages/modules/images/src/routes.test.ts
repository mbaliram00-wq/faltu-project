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
  app.use('/images', imageRoutes({ service, storage, baseUrl: 'https://cdn.faltu.app' }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/images`;

  afterAll(() => {
    server.close();
  });

  it('keeps private proof bytes out of the public image endpoint', async () => {
    const stored = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes: Buffer.from('private-proof'), productId: 'order-1', contentType: 'image/jpeg', private: true },
    );
    const response = await fetch(`${base}/${stored.id}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('continues to serve public catalog images', async () => {
    const bytes = Buffer.from('public-catalog-image');
    const stored = await storeImage(
      { kv, storage, baseUrl: 'https://cdn.faltu.app' },
      { bytes, productId: 'product-1', contentType: 'image/jpeg' },
    );
    const response = await fetch(`${base}/${stored.id}`);
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });
});
