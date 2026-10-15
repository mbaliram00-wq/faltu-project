import { prisma } from '@faltu/db';
import { getTypesenseConfig, searchTypesenseProducts, searchTypesenseGlobal, upsertProducts, ensureProductsCollection, } from './typesense.js';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isUuid(id) {
    return UUID_RE.test(id);
}
async function attachStoreMeta(base, deps) {
    let rating = null;
    if (deps.getStoreRating) {
        try {
            rating = (await deps.getStoreRating(base.id)) ?? null;
        }
        catch {
            rating = null;
        }
    }
    let fulfillment = {
        etaMinutes: null,
        openNow: null,
        openLocal: null,
        closeLocal: null,
        timezone: null,
        deliveryFeePaisa: null,
        freeDeliveryAbovePaisa: null,
    };
    if (deps.getStoreFulfillment) {
        try {
            fulfillment = (await deps.getStoreFulfillment(base.id)) ?? fulfillment;
        }
        catch {
            // keep nulls — a broken city config must not blank the store
        }
    }
    return {
        ...base,
        rating,
        ...fulfillment,
        // Manual partner switch outranks city hours: closed store reports closed
        // even inside the city's open window.
        openNow: base.isOpen === false ? false : fulfillment.openNow,
    };
}
/** Partner manual intake switch. Stores enter BUSY/PAUSED/CLOSED with no new orders. */
export async function setStoreIntake(storeId, mode, resumeAt) {
    const normalized = String(mode).toUpperCase();
    if (!['OPEN', 'BUSY', 'PAUSED', 'CLOSED', 'SCHEDULED'].includes(normalized)) {
        return false;
    }
    if (normalized === 'SCHEDULED') {
        const t = resumeAt ? Date.parse(String(resumeAt)) : NaN;
        if (!Number.isFinite(t) || t <= Date.now())
            return false;
    }
    const isOpen = normalized === 'OPEN';
    const updated = await prisma.store.updateMany({
        where: { id: storeId },
        data: {
            intakeMode: normalized,
            isOpen,
            intakeResumeAt: normalized === 'SCHEDULED' ? new Date(String(resumeAt)) : null,
        },
    });
    return updated.count === 1;
}
/** GS1 barcode first hit for this store. Never silent wrong-SKU. */
export async function findProductByBarcode(storeId, barcode) {
    return prisma.product.findFirst({ where: { storeId, barcode } });
}
/** Partner manual intake switch. City hours stay on `openNow` via getStore. */
export async function setStoreOpen(storeId, isOpen) {
    const updated = await prisma.store.updateMany({
        where: { id: storeId },
        data: isOpen
            ? { isOpen: true, intakeMode: 'OPEN', intakeResumeAt: null }
            : { isOpen: false },
    });
    return updated.count === 1;
}
function isCatalogDeps(v) {
    if (!v || typeof v !== 'object')
        return false;
    return ('getStoreRating' in v ||
        'getAvailableByProduct' in v ||
        'getStoreFulfillment' in v ||
        'isFeatureEnabled' in v);
}
/**
 * List stores. Call forms:
 * - `listStores()` / `listStores(deps)`
 * - `listStores({ q }, deps?)` Stage 64 name/location filter
 */
export async function listStores(depsOrOpts = {}, maybeDeps) {
    let opts = {};
    let deps = {};
    if (isCatalogDeps(depsOrOpts) && !maybeDeps) {
        deps = depsOrOpts;
    }
    else {
        opts = depsOrOpts;
        deps = maybeDeps ?? {};
    }
    const q = opts.q?.trim().slice(0, 64) ?? '';
    // Stage 309
    const nameExact = !q && opts.name ? opts.name.trim().slice(0, 64) : '';
    const namePrefix = !q && !nameExact && opts.namePrefix ? opts.namePrefix.trim().slice(0, 64) : '';
    const nameSuffix = !q && !nameExact && !namePrefix && opts.nameSuffix
        ? opts.nameSuffix.trim().slice(0, 64)
        : '';
    const excludeNamePrefix = !q && !nameExact && !namePrefix && opts.excludeNamePrefix
        ? opts.excludeNamePrefix.trim().slice(0, 64)
        : '';
    const excludeNameSuffix = !q && !nameExact && !namePrefix && !nameSuffix && !excludeNamePrefix && opts.excludeNameSuffix
        ? opts.excludeNameSuffix.trim().slice(0, 64)
        : '';
    const locationPrefix = !q && !nameExact && !namePrefix && !nameSuffix && opts.locationPrefix
        ? opts.locationPrefix.trim().slice(0, 64)
        : '';
    const excludeLocationPrefix = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        opts.excludeLocationPrefix
        ? opts.excludeLocationPrefix.trim().slice(0, 64)
        : '';
    const locationSuffix = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        opts.locationSuffix
        ? opts.locationSuffix.trim().slice(0, 64)
        : '';
    const excludeLocationSuffix = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        !locationSuffix &&
        opts.excludeLocationSuffix
        ? opts.excludeLocationSuffix.trim().slice(0, 64)
        : '';
    const excludeLocationContains = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        !locationSuffix &&
        !excludeLocationSuffix &&
        opts.excludeLocationContains
        ? opts.excludeLocationContains.trim().slice(0, 64)
        : '';
    // Stage 429
    const nameContains = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        opts.nameContains
        ? opts.nameContains.trim().slice(0, 64)
        : '';
    const locationContains = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !locationSuffix &&
        !excludeLocationPrefix &&
        !excludeLocationSuffix &&
        !excludeLocationContains &&
        opts.locationContains
        ? opts.locationContains.trim().slice(0, 64)
        : '';
    // Stage 449
    const excludeNameContains = !q &&
        !nameExact &&
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        !nameContains &&
        opts.excludeNameContains
        ? opts.excludeNameContains.trim().slice(0, 64)
        : '';
    const take = (() => {
        const n = opts.limit === undefined ? 100 : Math.floor(Number(opts.limit));
        if (!Number.isFinite(n))
            return 100;
        return Math.min(100, Math.max(1, n));
    })();
    const skip = (() => {
        const n = opts.offset === undefined ? 0 : Math.floor(Number(opts.offset));
        if (!Number.isFinite(n) || n < 0)
            return 0;
        return Math.min(10_000, n);
    })();
    const stores = await prisma.store.findMany({
        where: q
            ? {
                OR: [
                    { name: { contains: q, mode: 'insensitive' } },
                    { location: { contains: q, mode: 'insensitive' } },
                ],
            }
            : nameExact
                ? { name: { equals: nameExact, mode: 'insensitive' } }
                : namePrefix
                    ? { name: { startsWith: namePrefix, mode: 'insensitive' } }
                    : nameSuffix
                        ? { name: { endsWith: nameSuffix, mode: 'insensitive' } }
                        : excludeNamePrefix
                            ? {
                                NOT: {
                                    name: { startsWith: excludeNamePrefix, mode: 'insensitive' },
                                },
                            }
                            : excludeNameSuffix
                                ? {
                                    NOT: {
                                        name: { endsWith: excludeNameSuffix, mode: 'insensitive' },
                                    },
                                }
                                : locationPrefix
                                    ? { location: { startsWith: locationPrefix, mode: 'insensitive' } }
                                    : excludeLocationPrefix
                                        ? {
                                            NOT: {
                                                location: {
                                                    startsWith: excludeLocationPrefix,
                                                    mode: 'insensitive',
                                                },
                                            },
                                        }
                                        : locationSuffix
                                            ? { location: { endsWith: locationSuffix, mode: 'insensitive' } }
                                            : excludeLocationSuffix
                                                ? {
                                                    NOT: {
                                                        location: {
                                                            endsWith: excludeLocationSuffix,
                                                            mode: 'insensitive',
                                                        },
                                                    },
                                                }
                                                : excludeLocationContains
                                                    ? {
                                                        NOT: {
                                                            location: {
                                                                contains: excludeLocationContains,
                                                                mode: 'insensitive',
                                                            },
                                                        },
                                                    }
                                                    : nameContains
                                                        ? { name: { contains: nameContains, mode: 'insensitive' } }
                                                        : locationContains
                                                            ? {
                                                                location: {
                                                                    contains: locationContains,
                                                                    mode: 'insensitive',
                                                                },
                                                            }
                                                            : excludeNameContains
                                                                ? {
                                                                    NOT: {
                                                                        name: {
                                                                            contains: excludeNameContains,
                                                                            mode: 'insensitive',
                                                                        },
                                                                    },
                                                                }
                                                                : undefined,
        select: { id: true, name: true, location: true, cuisine: true, imageUrl: true, createdAt: true, updatedAt: true },
        orderBy: {
            name: opts.sort === 'name_desc'
                ? 'desc'
                : opts.sort === 'rating_asc' || opts.sort === 'rating_desc'
                    ? 'asc'
                    : 'asc',
        },
        // Stage 150 rating sorts need full set then sort+page in memory
        take: opts.sort === 'rating_asc' || opts.sort === 'rating_desc' ? 100 : take,
        skip: opts.sort === 'rating_asc' || opts.sort === 'rating_desc' ? 0 : skip,
    });
    let result = await Promise.all(stores.map((s) => attachStoreMeta({
        id: s.id,
        name: s.name,
        location: s.location,
        cuisine: s.cuisine,
        imageUrl: s.imageUrl,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
    }, deps)));
    // Stage 107: min average stars
    if (opts.minRating !== undefined) {
        const min = Number(opts.minRating);
        if (Number.isFinite(min)) {
            result = result.filter((s) => s.rating != null && typeof s.rating.average === 'number' && s.rating.average >= min);
        }
    }
    // Stage 250
    if (opts.maxRating !== undefined) {
        const max = Number(opts.maxRating);
        if (Number.isFinite(max)) {
            result = result.filter((s) => s.rating != null && typeof s.rating.average === 'number' && s.rating.average <= max);
        }
    }
    // Stage 169
    if (opts.hasRating === true) {
        result = result.filter((s) => s.rating != null && typeof s.rating.average === 'number');
    }
    else if (opts.hasRating === false) {
        result = result.filter((s) => s.rating == null);
    }
    // Stage 180
    if (opts.hasLocation === true) {
        result = result.filter((s) => !!(s.location && String(s.location).trim()));
    }
    else if (opts.hasLocation === false) {
        result = result.filter((s) => !(s.location && String(s.location).trim()));
    }
    // Stage 150: rating sort after attach
    if (opts.sort === 'rating_asc' || opts.sort === 'rating_desc') {
        const dir = opts.sort === 'rating_asc' ? 1 : -1;
        result = [...result].sort((a, b) => {
            const ra = a.rating?.average ?? -1;
            const rb = b.rating?.average ?? -1;
            return ra < rb ? -dir : ra > rb ? dir : 0;
        });
        result = result.slice(skip, skip + take);
    }
    return result;
}
export async function getStore(storeId, deps = {}) {
    const store = await prisma.store.findUnique({
        where: { id: storeId },
        select: {
            id: true,
            name: true,
            location: true,
            cuisine: true,
            imageUrl: true,
            createdAt: true,
            updatedAt: true,
            // Partner ops read these off GET/PATCH /stores/:id (openapi Store).
            isOpen: true,
            intakeMode: true,
            intakeResumeAt: true,
        },
    });
    if (!store)
        return null;
    if (store.intakeMode === 'SCHEDULED' && store.intakeResumeAt && store.intakeResumeAt.getTime() <= Date.now()) {
        await prisma.store.updateMany({ where: { id: storeId }, data: { intakeMode: 'OPEN', isOpen: true, intakeResumeAt: null } });
        store.intakeMode = 'OPEN';
        store.isOpen = true;
        store.intakeResumeAt = null;
    }
    return attachStoreMeta({
        id: store.id,
        name: store.name,
        location: store.location,
        cuisine: store.cuisine,
        imageUrl: store.imageUrl,
        createdAt: store.createdAt.toISOString(),
        updatedAt: store.updatedAt.toISOString(),
        isOpen: store.isOpen,
        intakeMode: store.intakeMode,
        intakeResumeAt: store.intakeResumeAt ? store.intakeResumeAt.toISOString() : null,
    }, deps);
}
function productTake(limit) {
    const n = limit === undefined ? 200 : Math.floor(Number(limit));
    if (!Number.isFinite(n))
        return 200;
    return Math.min(200, Math.max(1, n));
}
function productSkip(offset) {
    const n = offset === undefined ? 0 : Math.floor(Number(offset));
    if (!Number.isFinite(n) || n < 0)
        return 0;
    return Math.min(10_000, n);
}
function applyPriceFilter(products, minPricePaisa, maxPricePaisa) {
    let out = products;
    if (minPricePaisa !== undefined && Number.isFinite(minPricePaisa)) {
        out = out.filter((p) => p.pricePaisa >= minPricePaisa);
    }
    if (maxPricePaisa !== undefined && Number.isFinite(maxPricePaisa)) {
        out = out.filter((p) => p.pricePaisa <= maxPricePaisa);
    }
    return out;
}
export function parseProductSort(raw) {
    if (!raw)
        return undefined;
    const s = String(raw).trim().toLowerCase();
    if (s === 'name' || s === 'price_asc' || s === 'price_desc')
        return s;
    return undefined;
}
function productOrderBy(sort) {
    if (sort === 'price_asc')
        return { pricePaisa: 'asc' };
    if (sort === 'price_desc')
        return { pricePaisa: 'desc' };
    return { name: 'asc' };
}
function sortProductsInMemory(products, sort) {
    if (!sort || sort === 'name') {
        return [...products].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sort === 'price_asc') {
        return [...products].sort((a, b) => a.pricePaisa - b.pricePaisa);
    }
    return [...products].sort((a, b) => b.pricePaisa - a.pricePaisa);
}
function facetsFromProducts(products) {
    const map = new Map();
    for (const p of products) {
        const c = p.category?.trim();
        if (!c)
            continue;
        map.set(c, (map.get(c) ?? 0) + 1);
    }
    return [...map.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => a.value.localeCompare(b.value));
}
/** Store-wide category counts (for chips even when filtered). */
async function storeCategoryFacets(storeId, q) {
    const query = q?.trim().slice(0, 64) ?? '';
    const products = await prisma.product.findMany({
        where: {
            storeId,
            ...(query
                ? {
                    OR: [
                        { name: { contains: query, mode: 'insensitive' } },
                        { description: { contains: query, mode: 'insensitive' } },
                    ],
                }
                : {}),
            category: { not: null },
        },
        select: { category: true },
        take: 500,
    });
    const map = new Map();
    for (const p of products) {
        const c = p.category?.trim();
        if (!c)
            continue;
        map.set(c, (map.get(c) ?? 0) + 1);
    }
    return [...map.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => a.value.localeCompare(b.value));
}
async function searchPostgres(storeId, opts) {
    const q = opts.q?.trim().slice(0, 64) ?? '';
    const category = opts.category?.trim().slice(0, 64) ?? '';
    // Stage 122: category prefix when exact category not set
    const categoryPrefix = !category && opts.categoryPrefix
        ? opts.categoryPrefix.trim().slice(0, 64)
        : '';
    // Stage 200: category suffix when exact/prefix not set
    const categorySuffix = !category && !categoryPrefix && opts.categorySuffix
        ? opts.categorySuffix.trim().slice(0, 64)
        : '';
    // Stage 308
    const excludeCategory = !category && opts.excludeCategory
        ? opts.excludeCategory.trim().slice(0, 64)
        : '';
    // Stage 368
    const excludeCategoryPrefix = !category && !categoryPrefix && !excludeCategory && opts.excludeCategoryPrefix
        ? opts.excludeCategoryPrefix.trim().slice(0, 64)
        : '';
    // Stage 388
    const excludeCategorySuffix = !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        opts.excludeCategorySuffix
        ? opts.excludeCategorySuffix.trim().slice(0, 64)
        : '';
    // Stage 408
    const excludeCategoryContains = !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        !excludeCategorySuffix &&
        opts.excludeCategoryContains
        ? opts.excludeCategoryContains.trim().slice(0, 64)
        : '';
    // Stage 140/210: name prefix/suffix
    const namePrefix = opts.namePrefix?.trim().slice(0, 64) ?? '';
    const nameSuffix = !namePrefix && opts.nameSuffix ? opts.nameSuffix.trim().slice(0, 64) : '';
    // Stage 328
    const excludeNamePrefix = !namePrefix && opts.excludeNamePrefix
        ? opts.excludeNamePrefix.trim().slice(0, 64)
        : '';
    // Stage 348
    const excludeNameSuffix = !namePrefix && !nameSuffix && !excludeNamePrefix && opts.excludeNameSuffix
        ? opts.excludeNameSuffix.trim().slice(0, 64)
        : '';
    // Stage 428
    const nameContains = !namePrefix && !nameSuffix && !excludeNamePrefix && !excludeNameSuffix && opts.nameContains
        ? opts.nameContains.trim().slice(0, 64)
        : '';
    const categoryContains = !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        !excludeCategorySuffix &&
        !excludeCategoryContains &&
        opts.categoryContains
        ? opts.categoryContains.trim().slice(0, 64)
        : '';
    // Stage 448
    const descriptionContains = opts.descriptionContains?.trim().slice(0, 64) ?? '';
    const excludeNameContains = !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        !nameContains &&
        opts.excludeNameContains
        ? opts.excludeNameContains.trim().slice(0, 64)
        : '';
    // Stage 463/464
    const excludeDescriptionContains = !descriptionContains &&
        !opts.descriptionPrefix &&
        !opts.descriptionSuffix &&
        !opts.description &&
        opts.excludeDescriptionContains
        ? opts.excludeDescriptionContains.trim().slice(0, 64)
        : '';
    const descriptionExact = !descriptionContains &&
        !opts.descriptionPrefix &&
        !opts.descriptionSuffix &&
        opts.description
        ? opts.description.trim().slice(0, 128)
        : '';
    const rows = await prisma.product.findMany({
        where: {
            storeId,
            listed: true,
            ...(opts.productId ? { id: opts.productId.trim().slice(0, 64) } : {}),
            ...(opts.variantGroupId
                ? { variantGroupId: opts.variantGroupId.trim().slice(0, 64) }
                : {}),
            ...(q
                ? {
                    OR: [
                        { name: { contains: q, mode: 'insensitive' } },
                        { description: { contains: q, mode: 'insensitive' } },
                    ],
                }
                : {}),
            ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
            ...(opts.brand?.trim()
                ? { brand: { equals: opts.brand.trim().slice(0, 64), mode: 'insensitive' } }
                : {}),
            ...(categoryPrefix
                ? { category: { startsWith: categoryPrefix, mode: 'insensitive' } }
                : {}),
            ...(categorySuffix
                ? { category: { endsWith: categorySuffix, mode: 'insensitive' } }
                : {}),
            ...(excludeCategory
                ? { NOT: { category: { equals: excludeCategory, mode: 'insensitive' } } }
                : {}),
            ...(excludeCategoryPrefix
                ? {
                    NOT: {
                        category: { startsWith: excludeCategoryPrefix, mode: 'insensitive' },
                    },
                }
                : {}),
            ...(excludeCategorySuffix
                ? {
                    NOT: {
                        category: { endsWith: excludeCategorySuffix, mode: 'insensitive' },
                    },
                }
                : {}),
            ...(excludeCategoryContains
                ? {
                    NOT: {
                        category: { contains: excludeCategoryContains, mode: 'insensitive' },
                    },
                }
                : {}),
            ...(opts.name
                ? { name: { equals: opts.name.trim().slice(0, 64), mode: 'insensitive' } }
                : namePrefix
                    ? { name: { startsWith: namePrefix, mode: 'insensitive' } }
                    : {}),
            ...(opts.excludeName && !opts.name
                ? { NOT: { name: { equals: opts.excludeName.trim().slice(0, 64), mode: 'insensitive' } } }
                : {}),
            ...(!opts.name && nameSuffix
                ? { name: { endsWith: nameSuffix, mode: 'insensitive' } }
                : {}),
            ...(excludeNamePrefix
                ? { NOT: { name: { startsWith: excludeNamePrefix, mode: 'insensitive' } } }
                : {}),
            ...(excludeNameSuffix
                ? { NOT: { name: { endsWith: excludeNameSuffix, mode: 'insensitive' } } }
                : {}),
            ...(nameContains
                ? { name: { contains: nameContains, mode: 'insensitive' } }
                : {}),
            ...(categoryContains
                ? { category: { contains: categoryContains, mode: 'insensitive' } }
                : {}),
            ...(descriptionContains
                ? { description: { contains: descriptionContains, mode: 'insensitive' } }
                : {}),
            ...(descriptionExact
                ? { description: { equals: descriptionExact, mode: 'insensitive' } }
                : {}),
            ...(opts.excludeDescription && !descriptionExact
                ? {
                    NOT: {
                        description: {
                            equals: opts.excludeDescription.trim().slice(0, 128),
                            mode: 'insensitive',
                        },
                    },
                }
                : {}),
            ...(excludeDescriptionContains
                ? {
                    NOT: {
                        description: {
                            contains: excludeDescriptionContains,
                            mode: 'insensitive',
                        },
                    },
                }
                : {}),
            ...(opts.excludeDescriptionPrefix && !descriptionContains && !descriptionExact
                ? {
                    NOT: {
                        description: {
                            startsWith: opts.excludeDescriptionPrefix.trim().slice(0, 64),
                            mode: 'insensitive',
                        },
                    },
                }
                : {}),
            ...(opts.excludeDescriptionSuffix &&
                !descriptionContains &&
                !descriptionExact &&
                !opts.excludeDescriptionPrefix
                ? {
                    NOT: {
                        description: {
                            endsWith: opts.excludeDescriptionSuffix.trim().slice(0, 64),
                            mode: 'insensitive',
                        },
                    },
                }
                : {}),
            ...(excludeNameContains
                ? { NOT: { name: { contains: excludeNameContains, mode: 'insensitive' } } }
                : {}),
            ...(opts.descriptionPrefix
                ? {
                    description: {
                        startsWith: opts.descriptionPrefix.trim().slice(0, 64),
                        mode: 'insensitive',
                    },
                }
                : opts.descriptionSuffix
                    ? {
                        description: {
                            endsWith: opts.descriptionSuffix.trim().slice(0, 64),
                            mode: 'insensitive',
                        },
                    }
                    : {}),
            ...(opts.productIdPrefix
                ? { id: { startsWith: opts.productIdPrefix.trim().slice(0, 64) } }
                : opts.productIdSuffix
                    ? { id: { endsWith: opts.productIdSuffix.trim().slice(0, 64) } }
                    : {}),
            ...(opts.hasCategory === true
                ? { category: { not: null } }
                : opts.hasCategory === false
                    ? { category: null }
                    : {}),
            ...(opts.hasDescription === true
                ? { description: { not: null } }
                : opts.hasDescription === false
                    ? { description: null }
                    : {}),
        },
        select: {
            id: true,
            storeId: true,
            name: true,
            description: true,
            pricePaisa: true,
            category: true,
            imageUrl: true,
            brand: true,
            packSize: true,
            unit: true,
            mrpPaisa: true,
            images: true,
            variantGroupId: true,
            variantLabel: true,
            veg: true,
            // Floor identity: GTIN for scan confirm, shelf for walk guidance. Both
            // nullable; a null barcode means the picker confirms that line from the
            // list instead of scanning it.
            barcode: true,
            location: true,
        },
        orderBy: productOrderBy(opts.sort),
        take: productTake(opts.limit),
        skip: productSkip(opts.offset),
    });
    let products = rows.map((p) => ({
        id: p.id,
        storeId: p.storeId,
        name: p.name,
        description: p.description,
        pricePaisa: p.pricePaisa,
        category: p.category,
        imageUrl: p.imageUrl,
        brand: p.brand,
        packSize: p.packSize,
        unit: p.unit,
        mrpPaisa: p.mrpPaisa,
        images: p.images,
        variantGroupId: p.variantGroupId,
        variantLabel: p.variantLabel,
        veg: p.veg,
        barcode: p.barcode,
        location: p.location,
        available: null,
    }));
    // Stage 75: price bounds (also applied post-stock for typesense path)
    products = applyPriceFilter(products, opts.minPricePaisa, opts.maxPricePaisa);
    // Facets: when category filter applied, still show store-level (or q-scoped) counts
    const categories = category || q
        ? await storeCategoryFacets(storeId, q || undefined)
        : facetsFromProducts(products);
    return { products, categories };
}
/** Stage 24: fill `available` from inventory hook (null when unwired). */
export async function attachAvailableStock(storeId, products, deps) {
    if (products.length === 0)
        return products;
    if (!deps.getAvailableByProduct) {
        return products.map((p) => ({ ...p, available: p.available ?? null }));
    }
    try {
        const map = await deps.getAvailableByProduct(storeId, products.map((p) => p.id));
        return products.map((p) => ({
            ...p,
            available: typeof map[p.id] === 'number' ? map[p.id] : 0,
        }));
    }
    catch {
        return products.map((p) => ({ ...p, available: null }));
    }
}
/** Stage 35: drop out-of-stock lines when `inStock` requested and stock is known. */
function applyInStockFilter(products, inStock) {
    if (!inStock)
        return products;
    return products.filter((p) => typeof p.available === 'number' && p.available > 0);
}
/**
 * Mode Q (Blinkit shape): a dark-store list never offers a SKU the picker
 * cannot reach — `available === 0` drops off the shelf by default, without the
 * caller opting in via `inStock`. Menu stores have no StockSlot rows, so the
 * fork is what stops this filter from emptying a restaurant menu.
 *
 * `available === null` (stock hook threw) stays on the list — never invent a
 * zero. A missing `isMenuStore` seam means "don't guess" (same rule as order
 * auto-accept). `inStock=true` keeps its own behaviour on every store.
 */
async function hideEmptyShelves(products, inStock, deps) {
    if (inStock)
        return applyInStockFilter(products, true);
    if (!deps.isMenuStore || !deps.getAvailableByProduct)
        return products;
    const storeIds = new Set(products.map((p) => p.storeId));
    const dark = new Set();
    for (const storeId of storeIds) {
        if (!(await deps.isMenuStore(storeId)))
            dark.add(storeId);
    }
    if (dark.size === 0)
        return products;
    return products.filter((p) => !dark.has(p.storeId) || (typeof p.available === 'number' && p.available > 0));
}
/**
 * Authoritative single product — PDP deep link, cold start, revalidation.
 * Returns null when the product id is unknown/deleted (caller maps to 404).
 */
export async function getProductById(productId, deps = {}) {
    const p = await prisma.product.findUnique({
        where: { id: productId },
        select: {
            id: true,
            storeId: true,
            name: true,
            description: true,
            pricePaisa: true,
            category: true,
            imageUrl: true,
            brand: true,
            packSize: true,
            unit: true,
            mrpPaisa: true,
            images: true,
            variantGroupId: true,
            variantLabel: true,
            veg: true,
        },
    });
    if (!p)
        return null;
    const [withStock] = await attachAvailableStock(p.storeId, [{ ...p, available: null }], deps);
    return withStock ?? null;
}
/**
 * Product search: Typesense when TYPESENSE_URL is set and healthy, else PostgreSQL ILIKE.
 * Empty `q` uses Typesense `*` when configured (full store + facets); fail-open to Postgres.
 * Always includes `categories` facet for UI chips.
 * Flag `typesense_search` (when wired) can force Postgres.
 * Stage 35: `inStock=true` filters to available > 0 after stock attach.
 */
export async function searchProducts(storeId, opts = {}, deps = {}) {
    const cfg = getTypesenseConfig();
    const typesenseAllowed = !deps.isFeatureEnabled || (await deps.isFeatureEnabled('typesense_search'));
    if (cfg && typesenseAllowed) {
        const hits = await searchTypesenseProducts(storeId, opts, cfg);
        if (hits !== null) {
            const withStock = await attachAvailableStock(storeId, hits.products.map((p) => ({ ...p, available: p.available ?? null })), deps);
            // Stage 63/71/75/122/140: sort, price, categoryPrefix, namePrefix, limit in memory
            let products = sortProductsInMemory(await hideEmptyShelves(withStock, opts.inStock, deps), opts.sort);
            products = applyPriceFilter(products, opts.minPricePaisa, opts.maxPricePaisa);
            if (opts.variantGroupId) {
                const gid = opts.variantGroupId.trim().slice(0, 64);
                products = products.filter((p) => p.variantGroupId === gid);
            }
            if (!opts.category && opts.categoryPrefix) {
                const pref = opts.categoryPrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => (p.category ?? '').toLowerCase().startsWith(pref));
                }
            }
            if (!opts.category && !opts.categoryPrefix && opts.categorySuffix) {
                const suf = opts.categorySuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => (p.category ?? '').toLowerCase().endsWith(suf));
                }
            }
            if (!opts.category && opts.excludeCategory) {
                const ex = opts.excludeCategory.trim().toLowerCase();
                if (ex) {
                    products = products.filter((p) => (p.category ?? '').toLowerCase() !== ex);
                }
            }
            if (!opts.category && !opts.categoryPrefix && !opts.excludeCategory && opts.excludeCategoryPrefix) {
                const pref = opts.excludeCategoryPrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => !(p.category ?? '').toLowerCase().startsWith(pref));
                }
            }
            if (!opts.category &&
                !opts.categoryPrefix &&
                !opts.categorySuffix &&
                !opts.excludeCategory &&
                !opts.excludeCategoryPrefix &&
                opts.excludeCategorySuffix) {
                const suf = opts.excludeCategorySuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => !(p.category ?? '').toLowerCase().endsWith(suf));
                }
            }
            if (!opts.category &&
                !opts.categoryPrefix &&
                !opts.categorySuffix &&
                !opts.excludeCategory &&
                !opts.excludeCategoryPrefix &&
                !opts.excludeCategorySuffix &&
                opts.excludeCategoryContains) {
                const sub = opts.excludeCategoryContains.trim().toLowerCase();
                if (sub) {
                    products = products.filter((p) => !(p.category ?? '').toLowerCase().includes(sub));
                }
            }
            // Stage 490
            if (opts.productId) {
                const id = opts.productId.trim();
                if (id)
                    products = products.filter((p) => p.id === id);
            }
            // Stage 492
            if (opts.name) {
                const d = opts.name.trim().toLowerCase();
                if (d)
                    products = products.filter((p) => p.name.toLowerCase() === d);
            }
            // Stage 499
            if (!opts.name && opts.excludeName) {
                const d = opts.excludeName.trim().toLowerCase();
                if (d)
                    products = products.filter((p) => p.name.toLowerCase() !== d);
            }
            // Stage 428
            if (!opts.namePrefix && !opts.nameSuffix && opts.nameContains) {
                const sub = opts.nameContains.trim().toLowerCase();
                if (sub)
                    products = products.filter((p) => p.name.toLowerCase().includes(sub));
            }
            if (!opts.category &&
                !opts.categoryPrefix &&
                !opts.categorySuffix &&
                opts.categoryContains) {
                const sub = opts.categoryContains.trim().toLowerCase();
                if (sub) {
                    products = products.filter((p) => (p.category ?? '').toLowerCase().includes(sub));
                }
            }
            // Stage 448
            if (opts.descriptionContains) {
                const sub = opts.descriptionContains.trim().toLowerCase();
                if (sub) {
                    products = products.filter((p) => (p.description ?? '').toLowerCase().includes(sub));
                }
            }
            // Stage 463/464
            if (!opts.descriptionContains &&
                !opts.descriptionPrefix &&
                !opts.descriptionSuffix &&
                !opts.description &&
                opts.excludeDescriptionContains) {
                const sub = opts.excludeDescriptionContains.trim().toLowerCase();
                if (sub) {
                    products = products.filter((p) => !(p.description ?? '').toLowerCase().includes(sub));
                }
            }
            if (!opts.descriptionContains &&
                !opts.descriptionPrefix &&
                !opts.descriptionSuffix &&
                !opts.description &&
                opts.excludeDescriptionPrefix) {
                const pref = opts.excludeDescriptionPrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => !(p.description ?? '').toLowerCase().startsWith(pref));
                }
            }
            if (!opts.descriptionContains &&
                !opts.descriptionPrefix &&
                !opts.descriptionSuffix &&
                !opts.description &&
                !opts.excludeDescriptionPrefix &&
                opts.excludeDescriptionSuffix) {
                const suf = opts.excludeDescriptionSuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => !(p.description ?? '').toLowerCase().endsWith(suf));
                }
            }
            if (!opts.descriptionContains &&
                !opts.descriptionPrefix &&
                !opts.descriptionSuffix &&
                opts.description) {
                const d = opts.description.trim().toLowerCase();
                if (d) {
                    products = products.filter((p) => (p.description ?? '').toLowerCase() === d);
                }
            }
            // Stage 521
            if (!opts.description &&
                opts.excludeDescription) {
                const d = opts.excludeDescription.trim().toLowerCase();
                if (d) {
                    products = products.filter((p) => (p.description ?? '').toLowerCase() !== d);
                }
            }
            if (!opts.namePrefix && !opts.nameSuffix && opts.excludeNameContains) {
                const sub = opts.excludeNameContains.trim().toLowerCase();
                if (sub)
                    products = products.filter((p) => !p.name.toLowerCase().includes(sub));
            }
            if (opts.namePrefix) {
                const pref = opts.namePrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => p.name.toLowerCase().startsWith(pref));
                }
            }
            if (!opts.namePrefix && opts.nameSuffix) {
                const suf = opts.nameSuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => p.name.toLowerCase().endsWith(suf));
                }
            }
            if (!opts.namePrefix && opts.excludeNamePrefix) {
                const pref = opts.excludeNamePrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => !p.name.toLowerCase().startsWith(pref));
                }
            }
            if (!opts.namePrefix && !opts.nameSuffix && !opts.excludeNamePrefix && opts.excludeNameSuffix) {
                const suf = opts.excludeNameSuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => !p.name.toLowerCase().endsWith(suf));
                }
            }
            if (opts.descriptionPrefix) {
                const pref = opts.descriptionPrefix.trim().toLowerCase();
                if (pref) {
                    products = products.filter((p) => (p.description ?? '').toLowerCase().startsWith(pref));
                }
            }
            if (!opts.descriptionPrefix && opts.descriptionSuffix) {
                const suf = opts.descriptionSuffix.trim().toLowerCase();
                if (suf) {
                    products = products.filter((p) => (p.description ?? '').toLowerCase().endsWith(suf));
                }
            }
            if (opts.productIdPrefix) {
                const pref = opts.productIdPrefix.trim();
                if (pref) {
                    products = products.filter((p) => p.id.startsWith(pref));
                }
            }
            if (!opts.productIdPrefix && opts.productIdSuffix) {
                const suf = opts.productIdSuffix.trim();
                if (suf) {
                    products = products.filter((p) => p.id.endsWith(suf));
                }
            }
            if (opts.hasCategory === true) {
                products = products.filter((p) => !!(p.category && String(p.category).trim()));
            }
            else if (opts.hasCategory === false) {
                products = products.filter((p) => !(p.category && String(p.category).trim()));
            }
            if (opts.hasDescription === true) {
                products = products.filter((p) => !!(p.description && String(p.description).trim()));
            }
            else if (opts.hasDescription === false) {
                products = products.filter((p) => !(p.description && String(p.description).trim()));
            }
            const skip = productSkip(opts.offset);
            products = products.slice(skip, skip + productTake(opts.limit));
            return {
                backend: 'typesense',
                products,
                categories: hits.categories.length ? hits.categories : facetsFromProducts(products),
            };
        }
    }
    const { products: pgProducts, categories } = await searchPostgres(storeId, opts);
    const withStock = await attachAvailableStock(storeId, pgProducts, deps);
    return {
        backend: 'postgres',
        products: await hideEmptyShelves(withStock, opts.inStock, deps),
        categories,
    };
}
export async function listStoreProducts(storeId, opts = {}, deps = {}) {
    const { products } = await searchProducts(storeId, opts, deps);
    return products;
}
/** Index all (or one store's) products into Typesense. No-op if TYPESENSE_URL unset. */
export async function reindexProductsToTypesense(storeId) {
    const cfg = getTypesenseConfig();
    if (!cfg)
        return { indexed: 0, skipped: true };
    await ensureProductsCollection(cfg);
    const products = await prisma.product.findMany({
        where: storeId ? { storeId } : undefined,
        select: {
            id: true,
            storeId: true,
            name: true,
            description: true,
            pricePaisa: true,
            category: true,
            imageUrl: true,
            brand: true,
            packSize: true,
            unit: true,
            mrpPaisa: true,
            images: true,
            variantGroupId: true,
            variantLabel: true,
            veg: true,
        },
        take: 10_000,
    });
    const indexed = await upsertProducts(cfg, products);
    return { indexed, skipped: false };
}
const GLOBAL_STORE_POOL_CAP = 100;
const GLOBAL_STORE_HIT_CAP = 8;
// ponytail: PG global search loads ≤10k matching rows for in-memory rank +
// exact total; push ranking into SQL/Typesense if catalogs exceed that.
const GLOBAL_PG_WINDOW = 10_000;
function modeStoreWhere(mode) {
    if (mode === 'food')
        return { cuisine: { not: null } };
    if (mode === 'grocery')
        return { cuisine: null };
    return {};
}
/** Relevance tier — lower is better. */
function relevanceTier(p, ql) {
    const name = p.name.toLowerCase();
    if (name === ql)
        return 0;
    if (name.startsWith(ql))
        return 1;
    if (name.split(/[\s\-/,]+/).some((t) => t.startsWith(ql)))
        return 2;
    if (name.includes(ql))
        return 3;
    if ((p.description ?? '').toLowerCase().includes(ql))
        return 4;
    if ((p.category ?? '').toLowerCase().includes(ql))
        return 5;
    return 6;
}
/** Relevance rank with out-of-stock demoted, name as final tiebreak. */
function rankRelevance(products, q) {
    const ql = q.trim().toLowerCase();
    if (!ql)
        return products;
    return [...products].sort((a, b) => {
        const tier = relevanceTier(a, ql) - relevanceTier(b, ql);
        if (tier !== 0)
            return tier;
        const aOut = a.available === 0 ? 1 : 0;
        const bOut = b.available === 0 ? 1 : 0;
        if (aOut !== bOut)
            return aOut - bOut;
        return a.name.localeCompare(b.name);
    });
}
/** Stock attach across a mixed-store result set (order preserved). */
async function attachStockByStore(products, deps) {
    if (products.length === 0)
        return products;
    const groups = new Map();
    for (const p of products) {
        const g = groups.get(p.storeId) ?? [];
        g.push(p);
        groups.set(p.storeId, g);
    }
    const entries = [...groups.entries()];
    const attached = await Promise.all(entries.map(([storeId, ps]) => attachAvailableStock(storeId, ps, deps)));
    const byStore = new Map();
    entries.forEach(([storeId], i) => {
        const m = new Map();
        for (const p of attached[i] ?? [])
            m.set(p.id, p);
        byStore.set(storeId, m);
    });
    return products.map((p) => byStore.get(p.storeId)?.get(p.id) ?? p);
}
function matchStoreHits(pool, q) {
    if (!q)
        return [];
    const ql = q.toLowerCase();
    return pool
        .filter((s) => [s.name, s.location ?? '', s.cuisine ?? ''].some((v) => v.toLowerCase().includes(ql)))
        .slice(0, GLOBAL_STORE_HIT_CAP);
}
/**
 * Cross-store product + store search (Buyer App global search).
 *
 * Store pool is mode-scoped (food/grocery) and capped at 100 stores.
 * Typesense path: typo-tolerant relevance, `found` as exact total; skipped when
 * `inStock` is requested (stock hook lives outside Typesense — Postgres path
 * ranks + counts over the full window instead).
 */
export async function searchGlobal(opts = {}, deps = {}) {
    const q = opts.q?.trim().slice(0, 64) ?? '';
    const category = opts.category?.trim().slice(0, 64) ?? '';
    const brand = opts.brand?.trim().slice(0, 64) ?? '';
    const sort = opts.sort ?? 'relevance';
    const take = productTake(opts.limit);
    const skip = productSkip(opts.offset);
    const empty = {
        backend: 'postgres',
        total: 0,
        products: [],
        stores: [],
        categories: [],
    };
    const pool = await prisma.store.findMany({
        where: modeStoreWhere(opts.mode),
        select: {
            id: true,
            name: true,
            location: true,
            cuisine: true,
            imageUrl: true,
            createdAt: true,
            updatedAt: true,
        },
        orderBy: { name: 'asc' },
        take: GLOBAL_STORE_POOL_CAP,
    });
    if (pool.length === 0)
        return empty;
    const storeIds = pool.map((s) => s.id);
    const hitCores = matchStoreHits(pool, q);
    const stores = await Promise.all(hitCores.map((s) => attachStoreMeta({
        id: s.id,
        name: s.name,
        location: s.location,
        cuisine: s.cuisine,
        imageUrl: s.imageUrl,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
    }, deps)));
    const cfg = getTypesenseConfig();
    if (cfg && !opts.inStock) {
        const ts = await searchTypesenseGlobal(storeIds, {
            q,
            category: category || undefined,
            brand: brand || undefined,
            sort: sort === 'relevance' ? undefined : sort,
            minPricePaisa: opts.minPricePaisa,
            maxPricePaisa: opts.maxPricePaisa,
            limit: take,
            offset: skip,
        }, cfg);
        if (ts) {
            const products = await attachStockByStore(ts.products, deps);
            return {
                backend: 'typesense',
                total: ts.total,
                products,
                stores,
                categories: ts.categories.length ? ts.categories : facetsFromProducts(products),
            };
        }
        // fail-open → Postgres below
    }
    const priceWhere = opts.minPricePaisa !== undefined || opts.maxPricePaisa !== undefined
        ? {
            pricePaisa: {
                ...(opts.minPricePaisa !== undefined && Number.isFinite(opts.minPricePaisa)
                    ? { gte: Math.floor(opts.minPricePaisa) }
                    : {}),
                ...(opts.maxPricePaisa !== undefined && Number.isFinite(opts.maxPricePaisa)
                    ? { lte: Math.floor(opts.maxPricePaisa) }
                    : {}),
            },
        }
        : {};
    const rows = await prisma.product.findMany({
        where: {
            storeId: { in: storeIds },
            listed: true,
            ...(q
                ? {
                    OR: [
                        { name: { contains: q, mode: 'insensitive' } },
                        { description: { contains: q, mode: 'insensitive' } },
                        { category: { contains: q, mode: 'insensitive' } },
                    ],
                }
                : {}),
            ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
            ...(brand ? { brand: { equals: brand, mode: 'insensitive' } } : {}),
            ...priceWhere,
        },
        select: {
            id: true,
            storeId: true,
            name: true,
            description: true,
            pricePaisa: true,
            category: true,
            imageUrl: true,
            brand: true,
            packSize: true,
            unit: true,
            mrpPaisa: true,
            images: true,
            variantGroupId: true,
            variantLabel: true,
            veg: true,
        },
        orderBy: productOrderBy(sort === 'relevance' ? undefined : sort),
        take: GLOBAL_PG_WINDOW,
    });
    let products = rows.map((p) => ({
        id: p.id,
        storeId: p.storeId,
        name: p.name,
        description: p.description,
        pricePaisa: p.pricePaisa,
        category: p.category,
        imageUrl: p.imageUrl,
        brand: p.brand,
        packSize: p.packSize,
        unit: p.unit,
        mrpPaisa: p.mrpPaisa,
        images: p.images,
        variantGroupId: p.variantGroupId,
        variantLabel: p.variantLabel,
        veg: p.veg,
        available: null,
    }));
    products = await attachStockByStore(products, deps);
    products = await hideEmptyShelves(products, opts.inStock, deps);
    if (sort === 'relevance')
        products = rankRelevance(products, q);
    const total = products.length;
    return {
        backend: 'postgres',
        total,
        products: products.slice(skip, skip + take),
        stores,
        categories: facetsFromProducts(products),
    };
}
//# sourceMappingURL=service.js.map