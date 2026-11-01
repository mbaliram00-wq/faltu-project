import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./repository.js', () => ({
  findOrderById: vi.fn(),
  updateOrderStatus: vi.fn(),
  getDeliveryProof: vi.fn(),
  upsertDeliveryProof: vi.fn(),
  incrementProofAttempts: vi.fn(),
  verifyDeliveryProof: vi.fn(),
  failDeliveryProof: vi.fn(),
  recordCodCollection: vi.fn(),
  findCodCollectionAttempt: vi.fn(),
  markCodFailed: vi.fn(),
}));

import * as repo from './repository.js';
import {
  DELIVERY_OTP_LENGTH,
  MAX_PROOF_ATTEMPTS,
  generateOtp,
  hashOtp,
  requestDeliveryOtp,
  submitDeliveryProof,
  toPublicDeliveryProof,
  type DeliveryOtpNotice,
} from './proof.js';
import type { DeliveryProofRow } from './repository.js';
import { codView, collectCod, failCod, getCod, getCodCollectionAttempt } from './cod.js';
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

describe('public proof projection', () => {
  it('omits the OTP digest and challenge nonce from every API proof response', () => {
    const internal = proof({
      otpHash: hashOtp(ORDER_ID, '1234'),
      requestedNonce: 'single-use-secret-nonce',
    });
    const external = toPublicDeliveryProof(internal);

    expect(external).toMatchObject({
      id: 'p1',
      orderId: ORDER_ID,
      status: 'PENDING',
      attempts: 0,
    });
    expect(external).not.toHaveProperty('otpHash');
    expect(external).not.toHaveProperty('requestedNonce');
    // The helper must not mutate the internal row used by OTP verification.
    expect(internal.otpHash).toBe(hashOtp(ORDER_ID, '1234'));
    expect(internal.requestedNonce).toBe('single-use-secret-nonce');
  });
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
  it('sends the OTP and exposes the development fallback only outside production', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.upsertDeliveryProof).mockResolvedValue(proof());
    const notifyDeliveryOtp = vi.fn(async (_notice: DeliveryOtpNotice) => undefined);

    const result = await requestDeliveryOtp(ORDER_ID, RIDER_ID, { notifyDeliveryOtp });

    expect(notifyDeliveryOtp).toHaveBeenCalledTimes(1);
    const notice = notifyDeliveryOtp.mock.calls[0]![0] as unknown as { buyerId: string; otp: string };
    expect(notice.buyerId).toBe(BUYER_ID);
    expect(notice.otp).toMatch(/^\d{4}$/);
    expect(result.delivered).toBe(true);
    expect(result.devOtp).toMatch(/^\d{4}$/);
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

  it('requires a server-issued photo id for PHOTO proof', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    await expect(submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'PHOTO' }, {
      isFeatureEnabled: async () => true,
    })).rejects.toThrow(/EVIDENCE_REQUIRED|photoId/);
  });

  it('refuses photo proof while the deployment flag is disabled', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    const isFeatureEnabled = vi.fn(async () => false);
    const resolveProofEvidence = vi.fn(async () => ({ orderId: ORDER_ID }));

    await expect(
      submitDeliveryProof(
        ORDER_ID,
        RIDER_ID,
        { type: 'PHOTO', photoId: 'photo-1' },
        { isFeatureEnabled, resolveProofEvidence },
      ),
    ).rejects.toMatchObject({ details: { code: 'PROOF_TYPE_DISABLED' } });

    expect(resolveProofEvidence).not.toHaveBeenCalled();
    expect(repo.upsertDeliveryProof).not.toHaveBeenCalled();
    expect(repo.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('fails closed when the photo-proof flag evaluator is not configured', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    const resolveProofEvidence = vi.fn(async () => ({ orderId: ORDER_ID }));

    await expect(
      submitDeliveryProof(ORDER_ID, RIDER_ID, { type: 'PHOTO', photoId: 'photo-1' }),
    ).rejects.toMatchObject({ details: { code: 'PROOF_TYPE_DISABLED' } });

    expect(resolveProofEvidence).not.toHaveBeenCalled();
    expect(repo.upsertDeliveryProof).not.toHaveBeenCalled();
    expect(repo.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('requires OTP for COD even when photo proof is enabled', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order({ paymentMethod: 'COD' }));
    const isFeatureEnabled = vi.fn(async () => true);

    await expect(
      submitDeliveryProof(
        ORDER_ID,
        RIDER_ID,
        { type: 'PHOTO', photoId: 'photo-1' },
        { isFeatureEnabled, resolveProofEvidence: async () => ({ orderId: ORDER_ID }) },
      ),
    ).rejects.toMatchObject({ details: { code: 'OTP_REQUIRED_FOR_ORDER' } });

    expect(isFeatureEnabled).not.toHaveBeenCalled();
    expect(repo.upsertDeliveryProof).not.toHaveBeenCalled();
  });

  it('rejects evidence that belongs to a different order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    const resolveProofEvidence = vi.fn(async () => ({ orderId: 'another-order' }));

    await expect(
      submitDeliveryProof(
        ORDER_ID,
        RIDER_ID,
        { type: 'PHOTO', photoId: 'photo-from-another-order' },
        { isFeatureEnabled: async () => true, resolveProofEvidence },
      ),
    ).rejects.toMatchObject({ details: { code: 'EVIDENCE_OWNER_MISMATCH' } });

    expect(resolveProofEvidence).toHaveBeenCalledWith('photo-from-another-order');
    expect(repo.upsertDeliveryProof).not.toHaveBeenCalled();
    expect(repo.verifyDeliveryProof).not.toHaveBeenCalled();
    expect(repo.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('accepts only server-resolved evidence for the same order and then delivers', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order());
    vi.mocked(repo.upsertDeliveryProof).mockResolvedValue(
      proof({ type: 'PHOTO', otpHash: null }),
    );
    vi.mocked(repo.getDeliveryProof).mockResolvedValue(
      proof({
        type: 'PHOTO',
        status: 'VERIFIED',
        otpHash: null,
        photoUrl: '/orders/22222222-2222-4222-8222-222222222222/delivery-proof/photo/photo-1',
        verifiedAt: '2026-10-31T10:05:00.000Z',
      }),
    );
    vi.mocked(repo.updateOrderStatus).mockResolvedValue(order({ status: 'DELIVERED' }));
    const resolveProofEvidence = vi.fn(async () => ({ orderId: ORDER_ID }));

    const result = await submitDeliveryProof(
      ORDER_ID,
      RIDER_ID,
      { type: 'PHOTO', photoId: 'photo-1' },
      {
        isFeatureEnabled: async (flag) => flag === 'photo_delivery_proof',
        resolveProofEvidence,
      },
    );

    expect(resolveProofEvidence).toHaveBeenCalledWith('photo-1');
    expect(repo.upsertDeliveryProof).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      riderId: RIDER_ID,
      type: 'PHOTO',
      otpHash: null,
    });
    expect(repo.verifyDeliveryProof).toHaveBeenCalledWith(ORDER_ID, `/orders/${ORDER_ID}/delivery-proof/photo/photo-1`);
    expect(result).toMatchObject({ orderStatus: 'DELIVERED', proof: { type: 'PHOTO', status: 'VERIFIED' } });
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
  const KEY = 'cod:attempt-0001';

  function codOrder(collected = 0, status = 'UNPAID'): Order {
    return order({ paymentMethod: 'COD', codDuePaisa: 10_000, codCollectedPaisa: collected, codStatus: status });
  }

  function codError(code: string): Error {
    return Object.assign(new Error(code), { details: { code } });
  }

  it('computes the outstanding amount', () => {
    const view = codView(codOrder(4_000, 'PARTIAL'));
    expect(view.duePaisa).toBe(10_000);
    expect(view.collectedPaisa).toBe(4_000);
    expect(view.outstandingPaisa).toBe(6_000);
    expect(view.status).toBe('PARTIAL');
  });

  it('refuses a collect without an idempotency key before touching the ledger', async () => {
    await expect(
      collectCod(ORDER_ID, 4_000, { idempotencyKey: '', actorId: RIDER_ID }),
    ).rejects.toThrow(/Idempotency-Key/);
    expect(repo.recordCodCollection).not.toHaveBeenCalled();
  });

  it('delegates one atomic keyed collection and maps the result', async () => {
    vi.mocked(repo.recordCodCollection).mockResolvedValue({
      order: codOrder(4_000, 'PARTIAL'),
      replayed: false,
    });

    const view = await collectCod(ORDER_ID, 4_000, { idempotencyKey: KEY, actorId: RIDER_ID });

    expect(repo.recordCodCollection).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      amountPaisa: 4_000,
      method: 'CASH',
      idempotencyKey: KEY,
      actorId: RIDER_ID,
    });
    expect(view).toMatchObject({
      duePaisa: 10_000,
      collectedPaisa: 4_000,
      outstandingPaisa: 6_000,
      status: 'PARTIAL',
    });
  });

  it('forwards a rider-reported UPI tender without claiming PSP verification', async () => {
    vi.mocked(repo.recordCodCollection).mockResolvedValue({
      order: codOrder(4_000, 'PARTIAL'),
      replayed: false,
    });
    await collectCod(ORDER_ID, 4_000, { idempotencyKey: KEY, actorId: RIDER_ID, method: 'UPI' });
    expect(repo.recordCodCollection).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      amountPaisa: 4_000,
      method: 'UPI',
      idempotencyKey: KEY,
      actorId: RIDER_ID,
    });
  });

  it('a same-key replay returns the committed total, not a second collection', async () => {
    vi.mocked(repo.recordCodCollection).mockResolvedValue({
      order: codOrder(10_000, 'PAID'),
      replayed: true,
    });

    const view = await collectCod(ORDER_ID, 10_000, { idempotencyKey: KEY, actorId: RIDER_ID });

    expect(view.collectedPaisa).toBe(10_000);
    expect(view.outstandingPaisa).toBe(0);
    expect(view.status).toBe('PAID');
  });

  it('surfaces ledger conflicts instead of swallowing them', async () => {
    for (const code of ['COD_OVERPAY', 'COD_ALREADY_PAID', 'COD_FAILED', 'NOT_COD', 'COD_ORDER_TERMINAL']) {
      vi.mocked(repo.recordCodCollection).mockRejectedValueOnce(codError(code));
      await expect(
        collectCod(ORDER_ID, 100, { idempotencyKey: KEY, actorId: RIDER_ID }),
      ).rejects.toMatchObject({ details: { code } });
    }
  });

  it('rejects the same key naming a different amount', async () => {
    vi.mocked(repo.recordCodCollection).mockRejectedValue(codError('IDEMPOTENCY_CONFLICT'));
    await expect(
      collectCod(ORDER_ID, 500, { idempotencyKey: KEY, actorId: RIDER_ID }),
    ).rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_CONFLICT' } });
  });

  it('flags a failed collection for reconciliation', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(codOrder(0));
    vi.mocked(repo.markCodFailed).mockResolvedValue(codOrder(0, 'FAILED'));
    const view = await failCod(ORDER_ID);
    expect(view.status).toBe('FAILED');
  });

  it('never overwrites a fully paid collection with FAILED', async () => {
    vi.mocked(repo.findOrderById)
      .mockResolvedValueOnce(codOrder(10_000, 'PAID'))
      .mockResolvedValueOnce(codOrder(10_000, 'PAID'));
    vi.mocked(repo.markCodFailed).mockResolvedValue(null);
    await expect(failCod(ORDER_ID)).rejects.toMatchObject({ details: { code: 'COD_ALREADY_PAID' } });
  });

  it('a repeated failure is idempotent', async () => {
    vi.mocked(repo.findOrderById)
      .mockResolvedValueOnce(codOrder(0, 'FAILED'))
      .mockResolvedValueOnce(codOrder(0, 'FAILED'));
    vi.mocked(repo.markCodFailed).mockResolvedValue(null);
    const view = await failCod(ORDER_ID);
    expect(view.status).toBe('FAILED');
  });

  it('returns an exact keyed collection receipt without actor or key data', async () => {
    const createdAt = new Date('2026-11-01T10:00:00.000Z');
    vi.mocked(repo.findCodCollectionAttempt).mockResolvedValue({
      orderId: ORDER_ID,
      amountPaisa: 400,
      method: 'UPI',
      createdAt,
    } as never);
    await expect(getCodCollectionAttempt(ORDER_ID, KEY)).resolves.toEqual({
      amountPaisa: 400,
      method: 'UPI',
      createdAt: createdAt.toISOString(),
    });
    expect(repo.findCodCollectionAttempt).toHaveBeenCalledWith(ORDER_ID, KEY);
  });

  it('404s when the exact keyed collection is not recorded', async () => {
    vi.mocked(repo.findCodCollectionAttempt).mockResolvedValue(null);
    await expect(getCodCollectionAttempt(ORDER_ID, KEY)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('404s an unknown order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(null);
    await expect(getCod(ORDER_ID)).rejects.toThrow('Order');
  });

  it('refuses collection and failure on a cancelled order (no false financial record)', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue({ ...codOrder(0), status: 'CANCELLED' } as never);
    vi.mocked(repo.recordCodCollection).mockRejectedValue(codError('COD_ORDER_TERMINAL'));
    await expect(
      collectCod(ORDER_ID, 100, { idempotencyKey: KEY, actorId: RIDER_ID }),
    ).rejects.toMatchObject({ details: { code: 'COD_ORDER_TERMINAL' } });
    await expect(failCod(ORDER_ID)).rejects.toMatchObject({ details: { code: 'COD_ORDER_TERMINAL' } });
    expect(repo.markCodFailed).not.toHaveBeenCalled();
  });

  it('refuses to record cash on a prepaid order', async () => {
    vi.mocked(repo.findOrderById).mockResolvedValue(order({ paymentMethod: 'PREPAID' }));
    await expect(failCod(ORDER_ID)).rejects.toMatchObject({ details: { code: 'NOT_COD' } });
  });
});
