import { describe, expect, it, vi } from 'vitest';
import {
  createPartnerOutlet,
  createPartnerWithStore,
  listPartnerOutlets,
  normalizePartnerRegistration,
  pendingKey,
  readPendingPartner,
  startPartnerRegistration,
  type PartnerPrisma,
} from './auth-partner.js';
import { normalizePhone } from './auth-otp.js';

function memKv() {
  const m = new Map<string, string>();
  return {
    m,
    set: vi.fn(async (k: string, v: string) => { m.set(k, v); }),
    get: vi.fn(async (k: string) => m.get(k) ?? null),
    del: vi.fn(async (k: string) => { m.delete(k); }),
  };
}

function fakePrisma(users: { id: string; role: string; phone: string }[] = []) {
  const stores: { id: string; name: string; isOpen: boolean; intakeMode: string; partnerId: string; state: string }[] = [];
  let seq = 0;
  const prisma: PartnerPrisma = {
    user: {
      findFirst: vi.fn(async (args) => {
        const u = users.find((x) => x.phone === args.where.phone);
        return u ? { id: u.id, role: u.role } : null;
      }),
      create: vi.fn(async (args) => {
        const u = { id: `u${++seq}`, role: args.data.role, phone: args.data.phone };
        users.push(u);
        return { id: u.id };
      }),
    },
    store: {
      findMany: vi.fn(async (args) =>
        stores
          .filter((s) => s.partnerId === args.where.partnerId)
          .map((s) => ({ id: s.id, name: s.name, isOpen: s.isOpen, intakeMode: s.intakeMode })),
      ),
      create: vi.fn(async (args) => {
        const s = {
          id: `s${++seq}`,
          name: args.data.name,
          isOpen: args.data.isOpen,
          intakeMode: args.data.intakeMode,
          partnerId: args.data.partnerId,
          state: args.data.state ?? '',
        };
        stores.push(s);
        return { id: s.id };
      }),
    },
  };
  return { prisma, stores, users };
}

const validBody = {
  name: 'Asha Rao',
  phone: '9876543210',
  restaurantName: 'Truffle Kitchen',
  location: 'Koramangala',
  cuisine: 'Italian',
};

describe('normalizePartnerRegistration', () => {
  it('trims the phone and canonicalizes it to +91 E.164', () => {
    const reg = normalizePartnerRegistration({ ...validBody, name: '  Asha Rao  ' });
    expect(reg.name).toBe('Asha Rao');
    expect(reg.phone).toBe('+919876543210');
    expect(reg.restaurantName).toBe('Truffle Kitchen');
    expect(reg.location).toBe('Koramangala');
    expect(reg.cuisine).toBe('Italian');
  });

  it('rejects a bad phone, a short name and a missing restaurant name', () => {
    expect(() => normalizePartnerRegistration({ ...validBody, phone: '123' })).toThrow(/phone/);
    expect(() => normalizePartnerRegistration({ ...validBody, name: 'A' })).toThrow(/name/);
    expect(() => normalizePartnerRegistration({ ...validBody, restaurantName: '' })).toThrow(/restaurantName/);
  });
});

describe('startPartnerRegistration', () => {
  it('stages the registration for a fresh phone', async () => {
    const kv = memKv();
    const { prisma } = fakePrisma();
    const reg = await startPartnerRegistration({ prisma, kv }, validBody);
    expect(reg.phone).toBe('+919876543210');
    const pending = await readPendingPartner(kv, reg.phone);
    expect(pending?.restaurantName).toBe('Truffle Kitchen');
  });

  it('refuses a phone that already has a non-partner account', async () => {
    const kv = memKv();
    const { prisma } = fakePrisma([{ id: 'u1', role: 'buyer', phone: '9876543210' }]);
    await expect(startPartnerRegistration({ prisma, kv }, validBody)).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_REGISTERED',
    });
  });

  it('lets an existing partner register another outlet', async () => {
    const kv = memKv();
    const { prisma } = fakePrisma([{ id: 'u1', role: 'partner', phone: '9876543210' }]);
    await expect(startPartnerRegistration({ prisma, kv }, validBody)).resolves.toMatchObject({ phone: '+919876543210' });
  });

  it('keeps the first staged registration when the form is submitted again', async () => {
    const kv = memKv();
    const { prisma } = fakePrisma();
    await startPartnerRegistration({ prisma, kv }, validBody);
    await startPartnerRegistration({ prisma, kv }, { ...validBody, restaurantName: 'Other Kitchen' });
    const pending = await readPendingPartner(kv, '+919876543210');
    expect(pending?.restaurantName).toBe('Truffle Kitchen');
  });
});

describe('createPartnerWithStore', () => {
  it('creates the partner and a closed, unapproved restaurant', async () => {
    const kv = memKv();
    const { prisma, stores, users } = fakePrisma();
    await startPartnerRegistration({ prisma, kv }, validBody);
    const created = await createPartnerWithStore({ prisma, kv }, '+919876543210');
    expect(users[0]?.role).toBe('partner');
    expect(stores[0]).toMatchObject({
      name: 'Truffle Kitchen',
      isOpen: false,
      intakeMode: 'CLOSED',
      partnerId: created.userId,
      state: 'BIHAR',
    });
    // The staged registration is consumed.
    expect(await readPendingPartner(kv, '+919876543210')).toBeNull();
  });

  it('refuses when no registration is staged', async () => {
    const kv = memKv();
    const { prisma } = fakePrisma();
    await expect(createPartnerWithStore({ prisma, kv }, '+919876543210')).rejects.toMatchObject({
      statusCode: 403,
      code: 'PARTNER_NOT_REGISTERED',
    });
  });
});

describe('partner outlets', () => {
  it('lists every restaurant of the partner and can add another one', async () => {
    const kv = memKv();
    const { prisma, stores } = fakePrisma();
    await startPartnerRegistration({ prisma, kv }, validBody);
    const created = await createPartnerWithStore({ prisma, kv }, '+919876543210');
    const outlets = await listPartnerOutlets(prisma, created.userId);
    expect(outlets).toHaveLength(1);
    const second = await createPartnerOutlet(prisma, created.userId, {
      name: 'Second Kitchen',
      phone: '9876543210',
      restaurantName: 'Second Kitchen',
      location: null,
      cuisine: null,
      state: null,
    });
    expect(second).toBeTruthy();
    const after = await listPartnerOutlets(prisma, created.userId);
    expect(after.map((s) => s.name)).toEqual(['Truffle Kitchen', 'Second Kitchen']);
    expect(stores[1]?.state).toBe('BIHAR');
  });
});

describe('pendingKey', () => {
  it('namespaces the pending registration per phone', () => {
    expect(pendingKey('9876543210')).toBe('faltu:auth:partner:pending:9876543210');
  });

  it('equivalent phone formats share one pending key (canonical identity)', () => {
    expect(pendingKey(normalizePhone('9876543210') as string)).toBe(
      pendingKey(normalizePhone('+919876543210') as string),
    );
  });
});
