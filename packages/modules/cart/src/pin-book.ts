/** Stage 54 lite: multi-address pin book — Redis `werone:buyer:pins:{userId}`. */

import { badRequest, conflict, notFound } from '@faltu/utils/error';
import {
  MAX_PIN_LABEL_LEN,
  setDeliveryPin,
  type DeliveryPin,
  type PinKv,
} from './pin.js';

export const MAX_SAVED_ADDRESSES = 5;

export interface SavedAddress {
  id: string;
  lat: number;
  lng: number;
  citySlug: string | null;
  label: string | null;
  updatedAt: string;
}

export interface AddressBook {
  userId: string;
  items: SavedAddress[];
  updatedAt: string;
}

const PREFIX = 'werone:buyer:pins:';
const TTL_SECONDS = 90 * 24 * 60 * 60;

const memory = new Map<string, AddressBook>();
let kv: PinKv | null = null;

export function configurePinBookKv(adapter: PinKv | null): void {
  kv = adapter;
}

function key(userId: string): string {
  return `${PREFIX}${userId}`;
}

function empty(userId: string): AddressBook {
  return { userId, items: [], updatedAt: new Date().toISOString() };
}

function parse(userId: string, raw: string | null): AddressBook | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as AddressBook;
    if (!data || typeof data !== 'object') return null;
    const items = Array.isArray(data.items)
      ? data.items
          .map((i) => ({
            id: String(i.id ?? ''),
            lat: Number(i.lat),
            lng: Number(i.lng),
            citySlug: i.citySlug ? String(i.citySlug) : null,
            label:
              i.label != null && String(i.label).trim()
                ? String(i.label).trim().slice(0, MAX_PIN_LABEL_LEN)
                : null,
            updatedAt: String(i.updatedAt ?? new Date().toISOString()),
          }))
          .filter(
            (i) =>
              i.id &&
              Number.isFinite(i.lat) &&
              Number.isFinite(i.lng) &&
              i.lat >= -90 &&
              i.lat <= 90 &&
              i.lng >= -180 &&
              i.lng <= 180,
          )
      : [];
    return {
      userId,
      items: items.slice(0, MAX_SAVED_ADDRESSES),
      updatedAt: data.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function load(userId: string): Promise<AddressBook> {
  if (kv) {
    try {
      const fromKv = parse(userId, await kv.get(key(userId)));
      if (fromKv) {
        memory.set(userId, fromKv);
        return fromKv;
      }
    } catch {
      /* fall through */
    }
  }
  return memory.get(userId) ?? empty(userId);
}

async function persist(book: AddressBook): Promise<AddressBook> {
  memory.set(book.userId, book);
  if (kv) {
    try {
      if (book.items.length === 0) {
        await kv.del(key(book.userId));
      } else {
        await kv.set(key(book.userId), JSON.stringify(book), TTL_SECONDS);
      }
    } catch {
      /* memory still holds */
    }
  }
  return book;
}

export async function listAddresses(
  userId: string,
  opts: {
    sort?: 'label_asc' | 'label_desc' | 'updated_desc' | 'citySlug_asc' | 'citySlug_desc';
    citySlug?: string;
    /** Stage 143 */
    limit?: number;
    /** Stage 153 */
    offset?: number;
    /** Stage 163: label startsWith (case-insensitive) */
    labelPrefix?: string;
    /** Stage 183 */
    hasLabel?: boolean;
    /** Stage 204 */
    citySlugPrefix?: string;
    /** Stage 224 */
    labelSuffix?: string;
    /** Stage 244 */
    citySlugSuffix?: string;
    /** Stage 283 */
    hasCitySlug?: boolean;
    /** Stage 303: exclude exact citySlug */
    excludeCitySlug?: string;
    /** Stage 323 */
    excludeLabelPrefix?: string;
    /** Stage 343 */
    excludeLabelSuffix?: string;
    /** Stage 363 */
    excludeCitySlugPrefix?: string;
    /** Stage 383 */
    excludeCitySlugSuffix?: string;
    /** Stage 403 */
    excludeLabelContains?: string;
    /** Stage 423 */
    labelContains?: string;
    /** Stage 423 */
    citySlugContains?: string;
    /** Stage 443 */
    excludeCitySlugContains?: string;
    /** Stage 481: exact label (case-insensitive) */
    label?: string;
    /** Stage 500 */
    excludeLabel?: string;
  } = {},
): Promise<AddressBook> {
  const book = await load(userId);
  let items = book.items;
  // Stage 119: filter by citySlug
  if (opts.citySlug) {
    const slug = opts.citySlug.trim().toLowerCase();
    if (slug) {
      items = items.filter((i) => (i.citySlug ?? '').toLowerCase() === slug);
    }
  }
  // Stage 303
  if (!opts.citySlug && opts.excludeCitySlug) {
    const slug = opts.excludeCitySlug.trim().toLowerCase();
    if (slug) {
      items = items.filter((i) => (i.citySlug ?? '').toLowerCase() !== slug);
    }
  }
  // Stage 363
  if (!opts.citySlug && !opts.excludeCitySlug && opts.excludeCitySlugPrefix) {
    const pref = opts.excludeCitySlugPrefix.trim().toLowerCase();
    if (pref) {
      items = items.filter((i) => !(i.citySlug ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 383
  if (
    !opts.citySlug &&
    !opts.excludeCitySlug &&
    !opts.excludeCitySlugPrefix &&
    opts.excludeCitySlugSuffix
  ) {
    const suf = opts.excludeCitySlugSuffix.trim().toLowerCase();
    if (suf) {
      items = items.filter((i) => !(i.citySlug ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 204
  if (!opts.citySlug && opts.citySlugPrefix) {
    const pref = opts.citySlugPrefix.trim().toLowerCase();
    if (pref) {
      items = items.filter((i) => (i.citySlug ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 244
  if (!opts.citySlug && !opts.citySlugPrefix && opts.citySlugSuffix) {
    const suf = opts.citySlugSuffix.trim().toLowerCase();
    if (suf) {
      items = items.filter((i) => (i.citySlug ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 163
  if (opts.labelPrefix) {
    const pref = opts.labelPrefix.trim().toLowerCase();
    if (pref) {
      items = items.filter((i) => (i.label ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 323
  if (!opts.labelPrefix && opts.excludeLabelPrefix) {
    const pref = opts.excludeLabelPrefix.trim().toLowerCase();
    if (pref) {
      items = items.filter((i) => !(i.label ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 343
  if (!opts.labelSuffix && opts.excludeLabelSuffix) {
    const suf = opts.excludeLabelSuffix.trim().toLowerCase();
    if (suf) {
      items = items.filter((i) => !(i.label ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 403
  if (
    !opts.labelPrefix &&
    !opts.labelSuffix &&
    !opts.excludeLabelPrefix &&
    !opts.excludeLabelSuffix &&
    opts.excludeLabelContains
  ) {
    const sub = opts.excludeLabelContains.trim().toLowerCase();
    if (sub) {
      items = items.filter((i) => !(i.label ?? '').toLowerCase().includes(sub));
    }
  }
  // Stage 423
  if (!opts.labelPrefix && !opts.labelSuffix && opts.labelContains) {
    const sub = opts.labelContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => (i.label ?? '').toLowerCase().includes(sub));
  }
  // Stage 481
  if (
    !opts.labelPrefix &&
    !opts.labelSuffix &&
    !opts.labelContains &&
    opts.label
  ) {
    const d = opts.label.trim().toLowerCase();
    if (d) items = items.filter((i) => (i.label ?? '').toLowerCase() === d);
  }
  // Stage 500
  if (opts.excludeLabel) {
    const d = opts.excludeLabel.trim().toLowerCase();
    if (d) items = items.filter((i) => (i.label ?? '').toLowerCase() !== d);
  }
  if (!opts.citySlug && !opts.citySlugPrefix && !opts.citySlugSuffix && opts.citySlugContains) {
    const sub = opts.citySlugContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => (i.citySlug ?? '').toLowerCase().includes(sub));
  }
  // Stage 443
  if (
    !opts.citySlug &&
    !opts.citySlugPrefix &&
    !opts.citySlugSuffix &&
    !opts.excludeCitySlug &&
    !opts.excludeCitySlugPrefix &&
    !opts.excludeCitySlugSuffix &&
    opts.excludeCitySlugContains
  ) {
    const sub = opts.excludeCitySlugContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => !(i.citySlug ?? '').toLowerCase().includes(sub));
  }
  // Stage 224
  if (opts.labelSuffix) {
    const suf = opts.labelSuffix.trim().toLowerCase();
    if (suf) {
      items = items.filter((i) => (i.label ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 183
  if (opts.hasLabel === true) {
    items = items.filter((i) => !!(i.label && String(i.label).trim()));
  } else if (opts.hasLabel === false) {
    items = items.filter((i) => !(i.label && String(i.label).trim()));
  }
  // Stage 283
  if (opts.hasCitySlug === true) {
    items = items.filter((i) => !!(i.citySlug && String(i.citySlug).trim()));
  } else if (opts.hasCitySlug === false) {
    items = items.filter((i) => !(i.citySlug && String(i.citySlug).trim()));
  }
  // Stage 106/264: optional sort
  if (opts.sort === 'label_asc' || opts.sort === 'label_desc') {
    const dir = opts.sort === 'label_asc' ? 1 : -1;
    items = [...items].sort((a, b) => {
      const la = (a.label ?? '').toLowerCase();
      const lb = (b.label ?? '').toLowerCase();
      return la < lb ? -dir : la > lb ? dir : 0;
    });
  } else if (opts.sort === 'updated_desc') {
    items = [...items].sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
    );
  } else if (opts.sort === 'citySlug_asc' || opts.sort === 'citySlug_desc') {
    const dir = opts.sort === 'citySlug_asc' ? 1 : -1;
    items = [...items].sort((a, b) => {
      const ca = (a.citySlug ?? '').toLowerCase();
      const cb = (b.citySlug ?? '').toLowerCase();
      return ca < cb ? -dir : ca > cb ? dir : 0;
    });
  }
  // Stage 153: offset then limit
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      items = items.slice(Math.min(100, off));
    }
  }
  // Stage 143: optional limit
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      items = items.slice(0, Math.min(20, n));
    }
  }
  return { ...book, items };
}

/** Stage 68: clear entire address book. */
export async function clearAddresses(userId: string): Promise<AddressBook> {
  return persist(empty(userId));
}

export async function addAddress(
  userId: string,
  input: { lat: number; lng: number; citySlug?: string | null; label?: string | null },
): Promise<AddressBook> {
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw badRequest('lat and lng must be finite numbers');
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw badRequest('lat must be −90…90 and lng −180…180');
  }
  let label: string | null = null;
  if (input.label !== undefined && input.label !== null) {
    const t = String(input.label).trim();
    if (t.length > MAX_PIN_LABEL_LEN) {
      throw badRequest(`label must be ≤ ${MAX_PIN_LABEL_LEN} characters`);
    }
    label = t || null;
  }
  const book = await load(userId);
  if (book.items.length >= MAX_SAVED_ADDRESSES) {
    throw conflict(`Address book full (max ${MAX_SAVED_ADDRESSES})`, {
      code: 'ADDRESS_BOOK_FULL',
      max: MAX_SAVED_ADDRESSES,
    });
  }
  const addr: SavedAddress = {
    id: crypto.randomUUID(),
    lat,
    lng,
    citySlug: input.citySlug?.trim() ? input.citySlug.trim() : null,
    label,
    updatedAt: new Date().toISOString(),
  };
  return persist({
    userId,
    items: [addr, ...book.items],
    updatedAt: new Date().toISOString(),
  });
}

export async function removeAddress(
  userId: string,
  addressId: string,
): Promise<AddressBook> {
  const book = await load(userId);
  const next = book.items.filter((i) => i.id !== addressId);
  if (next.length === book.items.length) throw notFound('Address');
  return persist({
    userId,
    items: next,
    updatedAt: new Date().toISOString(),
  });
}

/** Stage 57: patch lat/lng/label/citySlug on a saved address. */
export async function updateAddress(
  userId: string,
  addressId: string,
  input: {
    lat?: number;
    lng?: number;
    citySlug?: string | null;
    label?: string | null;
  },
): Promise<AddressBook> {
  const book = await load(userId);
  const idx = book.items.findIndex((i) => i.id === addressId);
  if (idx < 0) throw notFound('Address');
  const cur = book.items[idx]!;
  let lat = cur.lat;
  let lng = cur.lng;
  if (input.lat !== undefined) {
    lat = Number(input.lat);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw badRequest('lat must be −90…90');
    }
  }
  if (input.lng !== undefined) {
    lng = Number(input.lng);
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw badRequest('lng must be −180…180');
    }
  }
  let label = cur.label;
  if (input.label !== undefined) {
    if (input.label === null) {
      label = null;
    } else {
      const t = String(input.label).trim();
      if (t.length > MAX_PIN_LABEL_LEN) {
        throw badRequest(`label must be ≤ ${MAX_PIN_LABEL_LEN} characters`);
      }
      label = t || null;
    }
  }
  let citySlug = cur.citySlug;
  if (input.citySlug !== undefined) {
    citySlug =
      input.citySlug === null || input.citySlug === ''
        ? null
        : String(input.citySlug).trim() || null;
  }
  const next = [...book.items];
  next[idx] = {
    ...cur,
    lat,
    lng,
    label,
    citySlug,
    updatedAt: new Date().toISOString(),
  };
  return persist({
    userId,
    items: next,
    updatedAt: new Date().toISOString(),
  });
}

/** Stage 54: copy saved address into primary /cart/pin. */
export async function useAddress(
  userId: string,
  addressId: string,
): Promise<{ pin: DeliveryPin; book: AddressBook }> {
  const book = await load(userId);
  const addr = book.items.find((i) => i.id === addressId);
  if (!addr) throw notFound('Address');
  const pin = await setDeliveryPin(userId, {
    lat: addr.lat,
    lng: addr.lng,
    citySlug: addr.citySlug,
    label: addr.label,
  });
  return { pin, book };
}

export function _resetPinBookForTests(): void {
  memory.clear();
  kv = null;
}
