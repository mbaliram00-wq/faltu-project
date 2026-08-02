import { describe, it, expect, beforeEach } from 'vitest';
import { PharmacyService, memPharmacyKv, gateOrder, isUsableRx, type Prescription } from './index.js';

const AT = '2026-08-02T10:00:00Z';

function rx(over: Partial<Prescription> = {}): Prescription {
  return {
    id: 'rx1',
    userId: 'u1',
    issuedBy: 'Dr. A',
    status: 'APPROVED',
    expiresAt: '2027-08-02T10:00:00Z',
    coversItemIds: ['h1'],
    createdAt: '2026-07-01T00:00:00Z',
    ...over,
  };
}

describe('gateOrder', () => {
  it('passes when every H/S item covered by usable Rx', () => {
    const r = gateOrder(
      [{ itemId: 'h1', schedule: 'H' }, { itemId: 'otc1', schedule: 'OTC' }],
      [rx()],
      AT,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rxApproved).toEqual(['rx1']);
  });

  it('blocks missing, expired, rejected with item ids', () => {
    const missing = gateOrder([{ itemId: 'h9', schedule: 'H' }], [rx()], AT);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.missing).toEqual(['h9']);

    const expired = gateOrder(
      [{ itemId: 'h1', schedule: 'H' }],
      [rx({ expiresAt: '2026-07-01T00:00:00Z' })],
      AT,
    );
    if (!expired.ok) expect(expired.expired).toEqual(['h1']);

    const rejected = gateOrder(
      [{ itemId: 'h1', schedule: 'H' }],
      [rx({ status: 'REJECTED' })],
      AT,
    );
    if (!rejected.ok) expect(rejected.rejected).toEqual(['h1']);
  });

  it('pending prescription is not usable', () => {
    expect(isUsableRx(rx({ status: 'PENDING' }), AT)).toBe(false);
  });
});

describe('PharmacyService', () => {
  let kv: ReturnType<typeof memPharmacyKv>;
  let svc: PharmacyService;
  let pharmacyId: string;
  let rxId: string;

  beforeEach(async () => {
    kv = memPharmacyKv();
    svc = new PharmacyService(kv);
    const p = await svc.registerPharmacy({ name: 'CarePlus', license: 'DL-2026-001', status: 'active' });
    pharmacyId = p.id;
  });

  it('full flow: submit Rx → approve → order passes gate → lifecycle', async () => {
    const h = await svc.addItem({ pharmacyId, name: 'Amoxicillin', pricePaisa: 18_000, schedule: 'H', available: true });
    const otc = await svc.addItem({ pharmacyId, name: 'Paracetamol', pricePaisa: 1_500, schedule: 'OTC', available: true });
    const rx = await svc.submitPrescription({
      userId: 'u1',
      issuedBy: 'Dr. A',
      expiresAt: '2027-08-02T10:00:00Z',
      coversItemIds: [h.id],
      uploadRef: 'doc/scan-1.jpg',
    });
    rxId = rx.id;
    await expect(
      svc.createOrder({ pharmacyId, userId: 'u1', items: [{ itemId: h.id, quantity: 1 }], at: AT }),
    ).rejects.toMatchObject({ code: 'RX_GATE_BLOCKED' }); // PENDING

    await svc.reviewPrescription(rxId, 'APPROVED');
    const order = await svc.createOrder({
      pharmacyId,
      userId: 'u1',
      items: [{ itemId: h.id, quantity: 1 }, { itemId: otc.id, quantity: 2 }],
      at: AT,
    });
    expect(order.totalPaisa).toBe(18_000 + 2 * 1_500);
    expect(order.rxApproved).toContain(rxId);
    expect(order.status).toBe('CREATED');

    await svc.transitionOrder(order.id, 'DISPENSING');
    await svc.transitionOrder(order.id, 'READY');
    await svc.transitionOrder(order.id, 'PICKED_UP');
    expect((await svc.getOrder(order.id))?.status).toBe('PICKED_UP');
  });

  it('expired Rx blocks order', async () => {
    const h = await svc.addItem({ pharmacyId, name: 'X', pricePaisa: 1000, schedule: 'H', available: true });
    await svc.submitPrescription({
      userId: 'u1',
      issuedBy: 'Dr. A',
      expiresAt: '2026-07-01T00:00:00Z',
      coversItemIds: [h.id],
    });
    await svc.reviewPrescription((await svc.listPrescriptions('u1'))[0]!.id, 'APPROVED');
    await expect(
      svc.createOrder({ pharmacyId, userId: 'u1', items: [{ itemId: h.id, quantity: 1 }], at: AT }),
    ).rejects.toMatchObject({ code: 'RX_GATE_BLOCKED', expired: [h.id] });
  });

  it('paused pharmacy blocks orders', async () => {
    const otc = await svc.addItem({ pharmacyId, name: 'P', pricePaisa: 500, schedule: 'OTC', available: true });
    const pharm = await svc.getPharmacy(pharmacyId);
    pharm!.status = 'paused';
    await kv.set(`werone:rx:pharm:${pharmacyId}`, JSON.stringify(pharm));
    await expect(
      svc.createOrder({ pharmacyId, userId: 'u1', items: [{ itemId: otc.id, quantity: 1 }], at: AT }),
    ).rejects.toThrow('pharmacy paused');
  });
});
