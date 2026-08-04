/**
 * Image Optimization Pipeline (Roadmap Phase 2): responsive variant spec,
 * CDN URL building with cache-busting, dimension metadata for CLS-free
 * layouts. Codec conversion (WebP/AVIF via sharp) + CDN edge caching are
 * infra seams — this module owns the contract both sides work against.
 */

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

export interface ImagesKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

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
  private readonly kv: ImagesKv;
  private readonly cdn: CdnConfig;

  constructor(kv: ImagesKv, cdn: CdnConfig) {
    this.kv = kv;
    this.cdn = cdn;
  }

  /** Register dimensions + content version (from the codec pipeline seam). */
  async upsertMeta(input: { productId: string; url: string; width: number; height: number; version: string }): Promise<ImageMeta> {
    const meta: ImageMeta = { ...input, updatedAt: new Date().toISOString() };
    await this.kv.set(`werone:img:${input.productId}`, JSON.stringify(meta));
    return meta;
  }

  async getMeta(productId: string): Promise<ImageMeta | null> {
    const raw = await this.kv.get(`werone:img:${productId}`);
    return raw ? (JSON.parse(raw) as ImageMeta) : null;
  }

  /** Aspect-ratio box for CLS-free layout (width/height CSS hint). */
  async aspectBox(productId: string): Promise<{ width: number; height: number } | null> {
    const meta = await this.getMeta(productId);
    if (!meta) return null;
    return { width: meta.width, height: meta.height };
  }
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
