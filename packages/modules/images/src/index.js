/**
 * Image Optimization Pipeline (Roadmap Phase 2): responsive variant spec,
 * CDN URL building with cache-busting, dimension metadata for CLS-free
 * layouts. Codec conversion (WebP/AVIF via sharp) + CDN edge caching are
 * infra seams — this module owns the contract both sides work against.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
/** Standard responsive ladder (mobile → desktop). */
export const VARIANT_LADDER = [
    { width: 160, format: 'webp', quality: 70 },
    { width: 320, format: 'webp', quality: 75 },
    { width: 480, format: 'webp', quality: 80 },
    { width: 640, format: 'webp', quality: 82 },
    { width: 1024, format: 'webp', quality: 85 },
];
/** Pick the variant closest to (but not over) a target display width. */
export function pickVariant(targetWidth, ladder = VARIANT_LADDER) {
    let best = ladder[0];
    for (const v of ladder) {
        if (v.width <= targetWidth)
            best = v;
        else
            break;
    }
    return best;
}
/**
 * CDN URL for a variant: /products/{productId}/{version}/{width}.webp
 * Version in the path → immutable caching, invalidated by new hash.
 */
export function cdnVariantUrl(cfg, productId, version, variant) {
    const format = variant.format === 'original' ? 'jpg' : variant.format;
    return `${cfg.baseUrl}/products/${productId}/${version}/${variant.width}.${format}`;
}
/** srcset attribute for responsive <img srcset="…">. */
export function srcset(cfg, productId, version, ladder = VARIANT_LADDER) {
    return ladder
        .map((v) => `${cdnVariantUrl(cfg, productId, version, v)} ${v.width}w`)
        .join(', ');
}
/** Cache headers contract: long max-age (immutable path) + SWR revalidate. */
export function cacheControl(version) {
    return `public, max-age=31536000, immutable; stale-while-revalidate=86400`;
}
export class ImageService {
    kv;
    cdn;
    constructor(kv, cdn) {
        this.kv = kv;
        this.cdn = cdn;
    }
    /** Register dimensions + content version (from the codec pipeline seam). */
    async upsertMeta(input) {
        const meta = { ...input, updatedAt: new Date().toISOString() };
        await this.kv.set(`faltu:img:${input.productId}`, JSON.stringify(meta));
        return meta;
    }
    async getMeta(productId) {
        const raw = await this.kv.get(`faltu:img:${productId}`);
        return raw ? JSON.parse(raw) : null;
    }
    /** Aspect-ratio box for CLS-free layout (width/height CSS hint). */
    async aspectBox(productId) {
        const meta = await this.getMeta(productId);
        if (!meta)
            return null;
        return { width: meta.width, height: meta.height };
    }
    /** Upload record for a stored image id (not a product id). */
    async getRecord(id) {
        const raw = await this.kv.get(`faltu:img:${id}`);
        return raw ? JSON.parse(raw) : null;
    }
}
/** UUID shape guard — also kills path traversal on disk-backed ids. */
export const IMAGE_UUID_RE = /^[0-9a-f-]{36}$/;
/**
 * Store one upload: deterministic id, optional codec pass (WebP), kv record
 * `faltu:img:{id}`. URL is CDN-shaped (`{baseUrl}/images/{id}`) — the GET
 * route behind it serves the stored bytes.
 */
export async function storeImage(deps, input) {
    const id = randomUUID();
    const bytes = deps.encoder ? await deps.encoder(input.bytes) : input.bytes;
    await deps.storage.put(id, bytes);
    const record = {
        productId: input.productId ?? null,
        webp: Boolean(deps.encoder),
        createdAt: new Date().toISOString(),
        contentType: input.contentType ?? null,
    };
    await deps.kv.set(`faltu:img:${id}`, JSON.stringify(record));
    return { url: `${deps.baseUrl}/images/${id}`, id, webp: Boolean(deps.encoder) };
}
/** Local-disk storage adapter: one file per id under dir. */
export function diskImageStorage(dir) {
    return {
        async put(id, buf) {
            await mkdir(dir, { recursive: true });
            await writeFile(join(dir, id), buf);
        },
        async get(id) {
            try {
                return await readFile(join(dir, id));
            }
            catch {
                return null;
            }
        },
    };
}
/** In-memory KV for tests/dev. */
export function memImagesKv() {
    const store = new Map();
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
//# sourceMappingURL=index.js.map