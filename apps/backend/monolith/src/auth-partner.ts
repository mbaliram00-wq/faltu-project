/**
 * Partner self-registration (Swiggy partner-app parity).
 *
 * Swiggy's owner app: phone -> OTP -> "enter restaurant details" -> the
 * restaurant appears in the console. Same shape here, minus the CKYC/PAN
 * screen: the phone OTP proves ownership, the restaurant starts closed and
 * waits for an admin approval stamp (`Store.approvedAt`).
 *
 * A phone that already has a non-partner account is NOT promoted — `User.role`
 * holds a single role, so flipping a buyer to partner would strip their
 * buyer-only powers (order ratings). Support promotes those accounts.
 */
import { AppError } from '@faltu/utils/error';
import { legacyPhoneVariants, normalizePhone } from './auth-otp.js';

const PENDING_TTL_SEC = 900;
const PENDING_PREFIX = 'faltu:auth:partner:pending:';

export interface PartnerRegistration {
  name: string;
  phone: string;
  restaurantName: string;
  location: string | null;
  cuisine: string | null;
  state: string | null;
}

export interface PartnerKv {
  set: (k: string, v: string, ttlSec: number) => Promise<unknown>;
  get: (k: string) => Promise<string | null>;
  del: (k: string) => Promise<unknown>;
}

export interface PartnerPrisma {
  user: {
    findFirst: (args: { where: { phone: string } }) => Promise<{ id: string; role: string } | null>;
    create: (args: {
      data: { phone: string; name: string; role: string };
    }) => Promise<{ id: string }>;
  };
  store: {
    findMany: (args: {
      where: { partnerId: string };
      select: { id: true; name: true; isOpen: true; intakeMode: true };
    }) => Promise<{ id: string; name: string; isOpen: boolean; intakeMode: string }[]>;
    create: (args: {
      data: {
        name: string;
        location: string | null;
        state: string;
        cuisine: string | null;
        partnerId: string;
        isOpen: boolean;
        intakeMode: string;
      };
    }) => Promise<{ id: string }>;
  };
}

export interface PartnerOutlet {
  id: string;
  name: string;
  isOpen: boolean;
  intakeMode: string;
}

function text(raw: unknown, field: string, min: number, max: number): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length < min || value.length > max) {
    throw new AppError(400, 'BAD_REQUEST', `${field} must be ${min}-${max} characters`);
  }
  return value;
}

function optionalText(raw: unknown, field: string, max: number): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length > max) {
    throw new AppError(400, 'BAD_REQUEST', `${field} must be at most ${max} characters`);
  }
  return value || null;
}

/** Validate the registration form. Throws AppError(400) on bad input. */
export function normalizePartnerRegistration(raw: unknown): PartnerRegistration {
  const body = (raw ?? {}) as Record<string, unknown>;
  const phone = normalizePhone(typeof body['phone'] === 'string' ? body['phone'] : '');
  if (!phone) throw new AppError(400, 'BAD_REQUEST', 'phone must be 10-15 digits');
  return {
    name: text(body['name'], 'name', 2, 80),
    phone,
    restaurantName: text(body['restaurantName'], 'restaurantName', 2, 80),
    location: optionalText(body['location'], 'location', 120),
    cuisine: optionalText(body['cuisine'], 'cuisine', 40),
    state: optionalText(body['state'], 'state', 40),
  };
}

export function pendingKey(phone: string): string {
  return `${PENDING_PREFIX}${phone}`;
}

/**
 * Stage the registration. An existing partner may register another outlet;
 * any other existing account is refused (no silent role promotion).
 */
export async function startPartnerRegistration(
  deps: { prisma: PartnerPrisma; kv: PartnerKv },
  raw: unknown,
): Promise<PartnerRegistration> {
  const reg = normalizePartnerRegistration(raw);
  const legacy = legacyPhoneVariants(reg.phone)[0];
  const existing =
    (await deps.prisma.user.findFirst({ where: { phone: reg.phone } })) ??
    (legacy ? await deps.prisma.user.findFirst({ where: { phone: legacy } }) : null);
  if (existing && existing.role !== 'partner') {
    throw new AppError(409, 'ALREADY_REGISTERED', 'Phone already has a non-partner account');
  }
  const pending = await deps.kv.get(pendingKey(reg.phone));
  if (!pending) {
    await deps.kv.set(pendingKey(reg.phone), JSON.stringify(reg), PENDING_TTL_SEC);
  }
  return reg;
}

/** Read the staged registration (null when none is pending). */
export async function readPendingPartner(
  kv: PartnerKv,
  phone: string,
): Promise<PartnerRegistration | null> {
  const raw = await kv.get(pendingKey(phone));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PartnerRegistration;
  } catch {
    return null;
  }
}

/**
 * Turn a verified phone into a partner + its first restaurant.
 * The restaurant starts closed and unapproved — an admin stamps
 * `approvedAt` before it can take orders.
 */
export async function createPartnerWithStore(
  deps: { prisma: PartnerPrisma; kv: PartnerKv },
  phone: string,
): Promise<{ userId: string; storeId: string }> {
  const reg = await readPendingPartner(deps.kv, phone);
  if (!reg) {
    throw new AppError(403, 'PARTNER_NOT_REGISTERED', 'No pending restaurant registration for this phone');
  }
  // Reuse an existing partner account for this phone (outlet added to the
  // same login) instead of minting a duplicate User row.
  let user = await deps.prisma.user.findFirst({ where: { phone } });
  if (user && user.role !== 'partner') {
    throw new AppError(409, 'ALREADY_REGISTERED', 'Phone already has a non-partner account');
  }
  if (!user) {
    try {
      const created = await deps.prisma.user.create({ data: { phone, name: reg.name, role: 'partner' } });
      user = { id: created.id, role: 'partner' };
    } catch (e) {
      // Lost a concurrent registration race — re-fetch the winner.
      if ((e as { code?: string })?.code !== 'P2002') throw e;
      user = await deps.prisma.user.findFirst({ where: { phone } });
      if (!user || user.role !== 'partner') {
        throw new AppError(409, 'ALREADY_REGISTERED', 'Phone already has a non-partner account');
      }
    }
  }
  const store = await deps.prisma.store.create({
    data: {
      name: reg.restaurantName,
      location: reg.location,
      state: reg.state ?? 'KARNATAKA',
      cuisine: reg.cuisine,
      partnerId: user.id,
      isOpen: false,
      intakeMode: 'CLOSED',
    },
  });
  await deps.kv.del(pendingKey(phone));
  return { userId: user.id, storeId: store.id };
}

/** Add another outlet to an existing partner (Swiggy: one login, many restaurants). */
export async function createPartnerOutlet(
  prisma: PartnerPrisma,
  partnerId: string,
  reg: PartnerRegistration,
): Promise<string> {
  const store = await prisma.store.create({
    data: {
      name: reg.restaurantName,
      location: reg.location,
      state: reg.state ?? 'KARNATAKA',
      cuisine: reg.cuisine,
      partnerId,
      isOpen: false,
      intakeMode: 'CLOSED',
    },
  });
  return store.id;
}

/** Every restaurant this partner runs (Swiggy's outlet list). */
export async function listPartnerOutlets(
  prisma: PartnerPrisma,
  partnerId: string,
): Promise<PartnerOutlet[]> {
  return prisma.store.findMany({
    where: { partnerId },
    select: { id: true, name: true, isOpen: true, intakeMode: true },
  });
}
