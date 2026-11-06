/**
 * Image Optimization Pipeline (Roadmap Phase 2): responsive variant spec,
 * CDN URL building with cache-busting, dimension metadata for CLS-free
 * layouts. Codec conversion (WebP/AVIF via sharp) + CDN edge caching are
 * infra seams — this module owns the contract both sides work against.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StringKv } from '@faltu/utils/kv';

export interface ImageVariant {
  width: number;
  format: 'webp' | 'avif' | 'original';
  /** quality hint 0-100 */
  quality: number;
}

export interface ImageMeta {
  productId: string;
  url: string;
  width: number;
  height: number;
  /** content hash for cache-busting */
  version: string;
  updatedAt: string;
}

export type ImagesKv = StringKv;

/** Standard responsive ladder (mobile → desktop). */
export const VARIANT_LADDER: ImageVariant[] = [
  { width: 160, format: 'webp', quality: 70 },
  { width: 320, format: 'webp', quality: 75 },
  { width: 480, format: 'webp', quality: 80 },
  { width: 640, format: 'webp', quality: 82 },
  { width: 1024, format: 'webp', quality: 85 },
];

/** Pick the variant closest to (but not over) a target display width. */
export function pickVariant(
  targetWidth: number,
  ladder: ImageVariant[] = VARIANT_LADDER,
): ImageVariant {
  let best = ladder[0]!;
  for (const v of ladder) {
    if (v.width <= targetWidth) best = v;
    else break;
  }
  return best;
}

export interface CdnConfig {
  /** e.g. https://cdn.faltu.app */
  baseUrl: string;
  /** cache-busting query param name */
  versionParam?: string;
}

/**
 * CDN URL for a variant: /products/{productId}/{version}/{width}.webp
 * Version in the path → immutable caching, invalidated by new hash.
 */
export function cdnVariantUrl(
  cfg: CdnConfig,
  productId: string,
  version: string,
  variant: ImageVariant,
): string {
  const format = variant.format === 'original' ? 'jpg' : variant.format;
  return `${cfg.baseUrl}/products/${productId}/${version}/${variant.width}.${format}`;
}

/** srcset attribute for responsive <img srcset="…">. */
export function srcset(
  cfg: CdnConfig,
  productId: string,
  version: string,
  ladder: ImageVariant[] = VARIANT_LADDER,
): string {
  return ladder
    .map((v) => `${cdnVariantUrl(cfg, productId, version, v)} ${v.width}w`)
    .join(', ');
}

/** Cache headers contract: long max-age (immutable path) + SWR revalidate. */
export function cacheControl(version: string): string {
  return `public, max-age=31536000, immutable; stale-while-revalidate=86400`;
}

export class ImageService {
  readonly kv: ImagesKv;
  private readonly cdn: CdnConfig;

  constructor(kv: ImagesKv, cdn: CdnConfig) {
    this.kv = kv;
    this.cdn = cdn;
  }

  /** Register dimensions + content version (from the codec pipeline seam). */
  async upsertMeta(input: { productId: string; url: string; width: number; height: number; version: string }): Promise<ImageMeta> {
    const meta: ImageMeta = { ...input, updatedAt: new Date().toISOString() };
    await this.kv.set(`faltu:img:${input.productId}`, JSON.stringify(meta));
    return meta;
  }

  async getMeta(productId: string): Promise<ImageMeta | null> {
    const raw = await this.kv.get(`faltu:img:${productId}`);
    return raw ? (JSON.parse(raw) as ImageMeta) : null;
  }

  /** Aspect-ratio box for CLS-free layout (width/height CSS hint). */
  async aspectBox(productId: string): Promise<{ width: number; height: number } | null> {
    const meta = await this.getMeta(productId);
    if (!meta) return null;
    return { width: meta.width, height: meta.height };
  }

  /** Upload record for a stored image id (not a product id). */
  async getRecord(id: string): Promise<StoredImageRecord | null> {
    const raw = await this.kv.get(`faltu:img:${id}`);
    return raw ? (JSON.parse(raw) as StoredImageRecord) : null;
  }
}

/** Blob store seam: local disk, S3, or CDN origin. */
export interface ImageStorage {
  put(id: string, buf: Buffer | Uint8Array): Promise<void>;
  get(id: string): Promise<Buffer | Uint8Array | null>;
}

/** Codec seam: WebP/AVIF encoder (sharp). When absent, bytes pass through. */
export type ImageEncoder = (buf: Buffer | Uint8Array) => Promise<Buffer | Uint8Array>;

export interface StoredImageRecord {
  productId: string | null;
  webp: boolean;
  createdAt: string;
  contentType: string | null;
  /** Private evidence must never be served by the public catalog image route. */
  private?: boolean;
}

/** UUID shape guard — also kills path traversal on disk-backed ids. */
export const IMAGE_UUID_RE = /^[0-9a-f-]{36}$/;

export type SupportedImageContentType = 'image/jpeg' | 'image/png' | 'image/webp';
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_UPLOAD_BASE64_CHARS = Math.ceil(MAX_IMAGE_UPLOAD_BYTES / 3) * 4;
const CANONICAL_IMAGE_BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Detect an actual raster format from its file signature; never trust a filename or MIME header. */
export function sniffImageContentType(
  input: Buffer | Uint8Array,
): SupportedImageContentType | null {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/** Strictly decode a public image upload and require declared MIME to match its signature. */
export function decodeImageUpload(
  data: unknown,
  declaredContentType?: unknown,
): { bytes: Buffer; contentType: SupportedImageContentType } | null {
  if (
    typeof data !== 'string' ||
    data.length === 0 ||
    data.length > MAX_IMAGE_UPLOAD_BASE64_CHARS ||
    !CANONICAL_IMAGE_BASE64_RE.test(data)
  ) {
    return null;
  }
  const bytes = Buffer.from(data, 'base64');
  if (
    bytes.length === 0 ||
    bytes.length > MAX_IMAGE_UPLOAD_BYTES ||
    bytes.toString('base64') !== data
  ) {
    return null;
  }
  const detected = sniffImageContentType(bytes);
  if (!detected) return null;
  // Optional means omitted, not null, blank or an unexpected JSON type.
  // Never silently ignore a malformed caller-supplied MIME declaration.
  if (declaredContentType !== undefined) {
    if (typeof declaredContentType !== 'string') return null;
    const declared = declaredContentType.trim().toLowerCase();
    if (!declared || declared !== detected) return null;
  }
  return { bytes, contentType: detected };
}

export interface StoreImageDeps {
  kv: ImagesKv;
  storage: ImageStorage;
  baseUrl: string;
  encoder?: ImageEncoder;
}

/**
 * Store one upload: deterministic id, optional codec pass (WebP), kv record
 * `faltu:img:{id}`. URL is CDN-shaped (`{baseUrl}/images/{id}`) — the GET
 * route behind it serves the stored bytes.
 */
export async function storeImage(
  deps: StoreImageDeps,
  input: { bytes: Buffer | Uint8Array; productId?: string; contentType?: string; private?: boolean },
): Promise<{ url: string; id: string; webp: boolean }> {
  const id = randomUUID();
  const bytes = deps.encoder ? await deps.encoder(input.bytes) : input.bytes;
  await deps.storage.put(id, bytes);
  const record: StoredImageRecord = {
    productId: input.productId ?? null,
    webp: Boolean(deps.encoder),
    createdAt: new Date().toISOString(),
    contentType: input.contentType ?? null,
    ...(input.private ? { private: true } : {}),
  };
  await deps.kv.set(`faltu:img:${id}`, JSON.stringify(record));
  return { url: `${deps.baseUrl}/images/${id}`, id, webp: Boolean(deps.encoder) };
}

/** Local-disk storage adapter: one file per id under dir. */
export function diskImageStorage(dir: string): ImageStorage {
  return {
    async put(id, buf) {
      if (!IMAGE_UUID_RE.test(id)) throw new Error('invalid image id');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, id), buf);
    },
    async get(id) {
      if (!IMAGE_UUID_RE.test(id)) return null;
      try {
        return await readFile(join(dir, id));
      } catch {
        return null;
      }
    },
  };
}

/** In-memory KV for tests/dev. */
export function memImagesKv(): ImagesKv {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}

export { imageRoutes } from './routes.js';
export type { ImageRouteDeps } from './routes.js';
