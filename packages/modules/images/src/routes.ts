/** Image HTTP surface: upload (admin/ops, base64 JSON) + byte serving by id. */
import { Router, type Request, type Response } from 'express';
import express from 'express';
import { requireRole } from '@faltu/utils/auth';
import {
  IMAGE_UUID_RE,
  ImageService,
  decodeImageUpload,
  sniffImageContentType,
  storeImage,
  type ImageEncoder,
  type ImageStorage,
} from './index.js';

export interface ImageRouteDeps {
  service: ImageService;
  storage: ImageStorage;
  baseUrl: string;
  /** May be unresolved (lazy sharp import at mount) — resolved per request. */
  encoder?: ImageEncoder | Promise<ImageEncoder | undefined>;
  /** SVG placeholder for products without uploaded images. */
  placeholder?: (productId: string) => Promise<{ svg: string; etag: string } | undefined> | { svg: string; etag: string } | undefined;
  /** Required: detect historical proof photos created before StoredImageRecord.private existed. */
  isLegacyPrivateProof: (id: string, productId: string | null) => Promise<boolean>;
}

export function imageRoutes(deps: ImageRouteDeps): Router {
  // Fail at mount time rather than silently exposing legacy evidence when a
  // caller forgets to provide the proof-ownership lookup.
  if (typeof deps.isLegacyPrivateProof !== 'function') {
    throw new Error('imageRoutes requires isLegacyPrivateProof to protect historical delivery-proof images');
  }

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
      const body = (req.body ?? {}) as { data?: unknown; productId?: string; contentType?: unknown };
      const decoded = decodeImageUpload(body.data, body.contentType);
      if (!decoded) {
        res.status(400).json({
          error: {
            code: 'BAD_REQUEST',
            message: 'data must be canonical base64 for a JPEG, PNG or WebP image and match contentType',
          },
        });
        return;
      }
      const encoder = await deps.encoder;
      const stored = await storeImage(
        { kv: deps.service.kv, storage: deps.storage, baseUrl: deps.baseUrl, encoder },
        { bytes: decoded.bytes, productId: body.productId, contentType: decoded.contentType },
      );
      res.status(201).json({ id: stored.id, url: stored.url, webp: stored.webp });
    },
  );

  r.get('/:id', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    // These defaults prevent intermediaries from caching private, missing or
    // malformed responses. Successful catalog assets opt into public caching.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    if (!IMAGE_UUID_RE.test(id)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }

    // Check metadata and legacy proof ownership before reading object bytes.
    const record = await deps.service.getRecord(id);
    if (record?.private === true) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }
    const legacyPrivate = await deps.isLegacyPrivateProof(id, record?.productId ?? null);
    if (legacyPrivate) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }

    const bytes = await deps.storage.get(id);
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

    // Stored bytes without a persisted record are historical/unknown objects —
    // fail closed rather than trusting opaque bytes.
    if (!record) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }

    // Derive MIME from stored bytes, not upload metadata, and reject old
    // arbitrary files even if their persisted record claims an image MIME.
    const contentType = sniffImageContentType(bytes);
    if (!contentType || (record.webp && contentType !== 'image/webp')) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(contentType).send(bytes);
  });

  return r;
}
