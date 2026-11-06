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
  /** SVG placeholder for products without an uploaded image (audit H3-adjacent
   * UX: /images/<productId> must never 404 for a seeded product). */
  placeholder?: (productId: string) => Promise<{ svg: string; etag: string } | undefined> | { svg: string; etag: string } | undefined;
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
      const body = (req.body ?? {}) as { data?: unknown; productId?: string; contentType?: unknown };
      const decoded = decodeImageUpload(body.data, body.contentType);
      if (!decoded) {
        res.status(400).json({
          error: {
            code: 'BAD_REQUEST',
            message: 'data must be canonical base64 for a JPEG, PNG, or WebP image; contentType must match the file bytes',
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
    // The public route is deliberately a catalog-image boundary. These headers
    // also protect 404s and records created before raster validation was wired.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    if (!IMAGE_UUID_RE.test(id)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'image not found' } });
      return;
    }

    // Do not even read object bytes for private or unknown records.
    const record = await deps.service.getRecord(id);
    if (!record || record.private === true) {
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

    // Revalidate persisted bytes too: old or manually-created records must not
    // let a caller-supplied MIME type turn arbitrary content into a public file.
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
