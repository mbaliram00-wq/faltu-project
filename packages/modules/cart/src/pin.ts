/** Stage 27 lite: saved buyer delivery pin — Redis `werone:buyer:pin:{userId}`. */

import { badRequest } from '@faltu/utils/error';

export interface DeliveryPin {
  userId: string;
  lat: number;
  lng: number;
  citySlug: string | null;
  /** Stage 49: optional human label (no reverse-geocode). */
  label: string | null;
  updatedAt: string;
}

export const MAX_PIN_LABEL_LEN = 80;

export interface PinKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

const PREFIX = 'werone:buyer:pin:';
const TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days

const memory = new Map<string, DeliveryPin>();
let kv: PinKv | null = null;

export function configurePinKv(adapter: PinKv | null): void {
  kv = adapter;
}

function key(userId: string): string {
  return `${PREFIX}${userId}`;
}

function parse(userId: string, raw: string | null): DeliveryPin | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as DeliveryPin;
    if (!data || typeof data !== 'object') return null;
    const lat = Number(data.lat);
    const lng = Number(data.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    const labelRaw =
      data.label != null && String(data.label).trim()
        ? String(data.label).trim().slice(0, MAX_PIN_LABEL_LEN)
        : null;
    return {
      userId,
      lat,
      lng,
      citySlug: data.citySlug ? String(data.citySlug) : null,
      label: labelRaw,
      updatedAt: data.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function getDeliveryPin(userId: string): Promise<DeliveryPin | null> {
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
  return memory.get(userId) ?? null;
}

export async function setDeliveryPin(
  userId: string,
  input: { lat: number; lng: number; citySlug?: string | null; label?: string | null },
): Promise<DeliveryPin> {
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
  const pin: DeliveryPin = {
    userId,
    lat,
    lng,
    citySlug: input.citySlug?.trim() ? input.citySlug.trim() : null,
    label,
    updatedAt: new Date().toISOString(),
  };
  memory.set(userId, pin);
  if (kv) {
    try {
      await kv.set(key(userId), JSON.stringify(pin), TTL_SECONDS);
    } catch {
      /* memory still holds */
    }
  }
  return pin;
}

export async function clearDeliveryPin(userId: string): Promise<{ cleared: true }> {
  memory.delete(userId);
  if (kv) {
    try {
      await kv.del(key(userId));
    } catch {
      /* ignore */
    }
  }
  return { cleared: true };
}

export function _resetPinsForTests(): void {
  memory.clear();
  kv = null;
}
