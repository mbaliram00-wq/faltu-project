/** Image HTTP surface: upload (admin/ops, base64 JSON) + byte serving by id. */
import { Router, type Request, type Response } from 'express';
import express from 'express';
import { requireRole } from '@faltu/utils/auth';
import {
  IMAGE_UUID_RE,
  ImageService,
  storeImage,
  type ImageEncoder,
  type ImageStorage,
} from './index.js';

/** 5 MB decoded payload cap (base64 inflates ~1.33x on the wire). */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export interface ImageRouteDeps {
  service: ImageService;
  storage: ImageStorage;
  baseUrl: string;
  /** May be unresolved (lazy sharp import at mount) — resolved per request. */
  encoder?: ImageEncoder | Promise<ImageEncoder | undefined>;
  /** SVG placeholder for products without an uploaded image (audit H3-adjacent
   * UX: /images/<productId> must never 404 for a seeded product). */
  placeholder?: (productId: string) => Promise<{ svg: string; etag: string } | undefined> | { svg: string; etag: string } | undefined;
  /** Detect historical proof photos created before StoredImageRecord.private existed. */
  isLegacyPrivateProof?: (id: string, productId: string | null) => Promise<boolean>;
}

export function imageRoutes(deps: ImageRouteDeps): Router {
  const r = Router();

  r.get('/meta/:productId', async (req: Request, res: Response) => {
    const meta = await deps.service.getMeta(req.params['productId'] as string);
    if (!meta) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'no image meta' } });
      return;
    }
    res.json(meta);
  });

  r.post(
    '/upload',
    express.json({ limit: '7mb' }),
    requireRole('admin', 'ops'),
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as { data?: unknown; productId?: string; contentType?: string };
      const data = body.data;
      if (typeof data !== 'string' || !BASE64_RE.test(data)) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'data must be a base64 string' } });
        return;
      }
      const bytes = Buffer.from(data, 'base64');
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'image empty or exceeds 5MB' } });
        return;
      }
      const encoder = await deps.encoder;
      const stored = await storeImage(
        { kv: deps.service.kv, storage: deps.storage, baseUrl: deps.baseUrl, encoder },
        { bytes, productId: body.productId, contentType: body.contentType },
      );
      res.status(201).json({ id: stored.id, url: stored.url, webp: stored.webp });
    },
  );

  r.get('/:id', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    if (!IMAGE_UUID_RE.test(id)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }
    const [bytes, record] = await Promise.all([deps.storage.get(id), deps.service.getRecord(id)]);
    const legacyPrivate = record && !record.private
      ? (await deps.isLegacyPrivateProof?.(id, record.productId ?? null)) === true
      : false;
    if (record?.private === true || legacyPrivate) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }
    if (!bytes) {
      const fallback = await deps.placeholder?.(id);
      if (fallback) {
        res.setHeader('ETag', fallback.etag);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        if (String(req.headers['if-none-match'] ?? '') === fallback.etag) {
          res.status(304).end();
          return;
        }
        res.type('image/svg+xml').send(fallback.svg);
        return;
      }
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }
    // Stored bytes without their metadata cannot be classified as public.
    if (!record) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const type = record.webp ? 'image/webp' : (record.contentType ?? 'image/png');
    res.type(type).send(bytes);
  });

  return r;
}
