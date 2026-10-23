import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./repository.js', () => ({
  findOrderById: vi.fn(),
  updateOrderStatus: vi.fn(),
  getDeliveryProof: vi.fn(),
  upsertDeliveryProof: vi.fn(),
  incrementProofAttempts: vi.fn(),
  verifyDeliveryProof: vi.fn(),
  failDeliveryProof: vi.fn(),
  updateCod: vi.fn(),
}));

import * as repo from './repository.js';
import {
  DELIVERY_OTP_LENGTH,
  MAX_PROOF_ATTEMPTS,
  generateOtp,
  hashOtp,
  requestDeliveryOtp,
  submitDeliveryProof,
  type DeliveryOtpNotice,
} from './proof.js';
import type { DeliveryProofRow } from './repository.js';
import { codView, collectCod, failCod, getCod } from './cod.js';
import type { Order } from './types.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const RIDER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BUYER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    buyerId: BUYER_ID,
    storeId: '33333333-3333-4333-8333-333333333333',
    status: 'IN_TRANSIT',
    totalPaisa: 10_000,
    deliveryFeePaisa: 0,
    surgeMultiplier: 1,
    surgeFeePaisa: 0,
    paymentMethod: 'PREPAID',
    codDuePaisa: 0,
    codCollectedPaisa: 0,
    codStatus: 'NONE',
    items: [],
    createdAt: '2026-09-21T10:00:00.000Z',
    updatedAt: '2026-09-21T10:00:00.000Z',
    ...overrides,
  } as Order;
}

function proof(overrides: Partial<DeliveryProofRow> = {}): DeliveryProofRow {
  return {
    id: 'p1',
    orderId: ORDER_ID,
    riderId: RIDER_ID,
    type: 'OTP',
    status: 'PENDING',
    attempts: 0,
    otpHash: hashOtp(ORDER_ID, '1234'),
    photoUrl: null,
    verifiedAt: null,
    createdAt: '2026-09-21T10:00:00.000Z',
    ...overrides,
  };
}

const originalNodeEnv = process.env['NODE_ENV'];

beforeEach(() => {
  vi.clearAllMocks();
  process.env['NODE_ENV'] = 'test';
});

afterEach(() => {
  process.env['NODE_ENV'] = originalNodeEnv;
});

describe('otp primitives', () => {
  it('generates a fixed-length numeric code', () => {
    const otp = generateOtp();
    expect(otp).toHaveLength(DELIVERY_OTP_LENGTH);
    expect(otp).toMatch(/^\d+$/);
  });

  it('hashes deterministically per order', () => {
    expect(hashOtp(ORDER_ID, '1234')).toBe(hashOtp(ORDER_ID, '1234'));
    expect(hashOtp(ORDER_ID, '1234')).not.toBe(hashOtp(ORDER_ID, '4321'));
    expect(hashOtp(ORDER_ID, '1234')).not.toBe(hashOtp('other', '1234'));
  });
});

describe('requestDeliveryOtp', () => {
  it('sends the OTP to the buyer and never returns it', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.upsertDeliveryProof).mockResolvedValue(proof());
    const notifyDeliveryOtp = vi.fn(async (_notice: DeliveryOtpNotice) => undefined);

    const result = await requestDeliveryOtp(ORDER_ID, RIDER_ID, { notifyDeliveryOtp });

    expect(notifyDeliveryOtp).toHaveBeenCalledTimes(1);
    const notice = notifyDeliveryOtp.mock.calls[0]![0] as unknown as { buyerId: string; otp: string };
    expect(notice.buyerId).toBe(BUYER_ID);
    expect(notice.otp).toMatch(/^\d{4}$/);
    expect(result.delivered).toBe(true);
    expect(result.devOtp).toBeUndefined();
  });

  it('exposes a dev fallback only outside production', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.upsertDeliveryProof).mockResolvedValue(proof());

    const dev = await requestDeliveryOtp(ORDER_ID, RIDER_ID, {});
    expect(dev.devOtp).toMatch(/^\d{4}$/);

    process.env['NODE_ENV'] = 'production';
    const prod = await requestDeliveryOtp(ORDER_ID, RIDER_ID, {});
    expect(prod.devOtp).toBeUndefined();
    expect(prod.delivered).toBe(false);
  });
});

describe('submitDeliveryProof', () => {
  it('rejects proof for a non-in-transit order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order({ status: 'ASSIGNED' }));
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '1234' })).rejects.toMatchObject({ details: { code: 'INVALID_PROOF_STATE' } });
  });

  it('rejects a malformed OTP', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '12' })).rejects.toThrow(/4–8 digits|photoUrl/);
  });

  it('rejects when no challenge was requested', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.getDeliveryProof).mockResolvedValue(null);
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '1234' })).rejects.toMatchObject({ details: { code: 'OTP_NOT_REQUESTED' } });
  });

  it('counts a wrong OTP and locks after the attempt ceiling', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.getDeliveryProof).mockResolvedValue(proof());
    vi.mocked(repo.incrementProofAttempts).mockResolvedValue(1);

    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '9999' })).rejects.toMatchObject({ details: { code: 'OTP_INVALID' } });
    expect(repo.incrementProofAttempts).toHaveBeenCalledWith(ORDER_ID);
    expect(repo.verifyDeliveryProof).not.toHaveBeenCalled();
  });

  it('locks an already-failed challenge', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.getDeliveryProof).mockResolvedValue(proof({ attempts: MAX_PROOF_ATTEMPTS }));
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '1234' })).rejects.toMatchObject({ details: { code: 'OTP_LOCKED' } });
  });

  it('requires a photo url for PHOTO proof', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'PHOTO' })).rejects.toThrow(/4–8 digits|photoUrl/);
  });

  it('verifies a correct OTP and transitions the order to DELIVERED', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.getDeliveryProof)
      .mockResolvedValueOnce(proof())
      .mockResolvedValueOnce(proof({ status: 'VERIFIED', verifiedAt: '2026-09-21T10:05:00.000Z' }));
    vi.mocked(repo.updateOrderStatus).mockResolvedValue(order({ status: 'DELIVERED' }));

    const result = await submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'OTP', otp: '1234' });

    expect(repo.verifyDeliveryProof).toHaveBeenCalledWith(ORDER_ID);
    expect(result.orderStatus).toBe('DELIVERED');
    expect(result.proof.status).toBe('VERIFIED');
  });
});

describe('COD collection', () => {
  function codOrder(collected = 0, status = 'UNPAID'): Order {
    return order({ paymentMethod: 'COD', codDuePaisa: 10_000, codCollectedPaisa: collected, codStatus: status });
  }

  beforeEach(() => {
    vi.mocked(repo.updateCod).mockImplementation(async (_id, patch) => {
      return codOrder(
        patch.collectedPaisa ?? 0,
        patch.status ?? 'UNPAID',
      );
    });
  });

  it('computes the outstanding amount', () => {
    const view = codView(codOrder(4_000, 'PARTIAL'));
    expect(view.duePaisa).toBe(10_000);
    expect(view.collectedPaisa).toBe(4_000);
    expect(view.outstandingPaisa).toBe(6_000);
    expect(view.status).toBe('PARTIAL');
  });

  it('records partial then full collection', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(0));
    const partial = await collectCod(ORDER_ID, 4_000);
    expect(partial.status).toBe('PARTIAL');

    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(4_000, 'PARTIAL'));
    const paid = await collectCod(ORDER_ID, 6_000);
    expect(paid.collectedPaisa).toBe(10_000);
    expect(paid.status).toBe('PAID');
  });

  it('rejects over-collection and non-COD orders', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(9_000, 'PARTIAL'));
    await expect(collectCod(ORDER_ID, 5_000)).rejects.toMatchObject({ details: { code: 'COD_OVERPAY' } });

    vi.mocked(repo.findOrderById).mockResolvedValue(order({ paymentMethod: 'PREPAID' }));
    await expect(collectCod(ORDER_ID, 100)).rejects.toMatchObject({ details: { code: 'NOT_COD' } });
  });

  it('flags a failed collection for reconciliation', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(0));
    const view = await failCod(ORDER_ID);
    expect(view.status).toBe('FAILED');
  });

  it('404s an unknown order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(null);
    await expect(getCod(ORDER_ID)).rejects.toThrow('Order');
  });

  it('refuses collection on a cancelled order (no false financial record)', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue({ ...codOrder(0), status: 'CANCELLED' } as never);
    await expect(collectCod(ORDER_ID, 100)).rejects.toMatchObject({ details: { code: 'COD_ORDER_TERMINAL' } });
    expect(repo.updateCod).not.toHaveBeenCalled();
  });

  it('refuses collection on a rejected order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue({ ...codOrder(0), status: 'REJECTED' } as never);
    await expect(collectCod(ORDER_ID, 100)).rejects.toMatchObject({ details: { code: 'COD_ORDER_TERMINAL' } });
    expect(repo.updateCod).not.toHaveBeenCalled();
  });

  it('concurrent collection: a lost race returns COD_COLLECT_RACE (not a silent overwrite)', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(4_000, 'PARTIAL'));
    // updateCod returns null because codCollectedPaisa changed under us.
    vi.mocked(repo.updateCod).mockResolvedValue(null);
    await expect(collectCod(ORDER_ID, 2_000)).rejects.toMatchObject({ details: { code: 'COD_COLLECT_RACE' } });
    // The optimistic guard must have been passed to updateCod.
    expect(repo.updateCod).toHaveBeenCalledWith(
      ORDER_ID,
      expect.objectContaining({ collectedPaisa: 6_000 }),
      4_000,
    );
  });

  it('failCod also refuses collection on a cancelled order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue({ ...codOrder(0), status: 'CANCELLED' } as never);
    await expect(failCod(ORDER_ID)).rejects.toMatchObject({ details: { code: 'COD_ORDER_TERMINAL' } });
    expect(repo.updateCod).not.toHaveBeenCalled();
  });
});
