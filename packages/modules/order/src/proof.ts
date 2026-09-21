/**
 * Proof of delivery (Phase 4) — OTP / photo / signature.
 * OTP is generated server-side, hashed at rest, and sent to the buyer through
 * the notifier seam; the rider never sees it. A verified proof transitions the
 * order to DELIVERED (the transition itself is the durable record).
 */
import { createHash, randomInt } from 'node:crypto';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as repo from './repository.js';
import { transitionOrder, type OrderServiceDeps } from './service.js';

export const DELIVERY_OTP_LENGTH = 4;
export const MAX_PROOF_ATTEMPTS = 5;

export type ProofType = 'OTP' | 'PHOTO' | 'SIGNATURE';

export interface DeliveryOtpNotice {
  orderId: string;
  buyerId: string;
  otp: string;
}

export type ProofDeps = OrderServiceDeps & {
  /** Buyer OTP delivery (notification module). Missing → dev fallback below. */
  notifyDeliveryOtp?: (notice: DeliveryOtpNotice) => Promise<void>;
};

export function hashOtp(orderId: string, otp: string): string {
  return createHash('sha256').update(`${orderId}:${otp}`).digest('hex');
}

export function generateOtp(): string {
  return String(randomInt(0, 10 ** DELIVERY_OTP_LENGTH)).padStart(DELIVERY_OTP_LENGTH, '0');
}

export interface RequestOtpResult {
  proof: repo.DeliveryProofRow;
  /** Buyer channel wired? */
  delivered: boolean;
  /**
   * Dev-only escape hatch when no buyer notifier is wired: the OTP is returned
   * so the flow is testable. Never returned when NODE_ENV=production.
   */
  devOtp?: string;
}

export async function requestDeliveryOtp(
  orderId: string,
  riderId: string,
  deps: ProofDeps = {},
): Promise<RequestOtpResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  const otp = generateOtp();
  const proof = await repo.upsertDeliveryProof({
    orderId,
    riderId,
    type: 'OTP',
    otpHash: hashOtp(orderId, otp),
  });
  if (deps.notifyDeliveryOtp) {
    try {
      await deps.notifyDeliveryOtp({ orderId, buyerId: order.buyerId, otp });
      return { proof, delivered: true };
    } catch {
      // Proof challenge still stands; fall through to the dev fallback.
    }
  }
  const isProd = typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production';
  return isProd ? { proof, delivered: false } : { proof, delivered: false, devOtp: otp };
}

export interface SubmitProofInput {
  type: ProofType;
  otp?: string;
  photoUrl?: string;
}

export interface SubmitProofResult {
  proof: repo.DeliveryProofRow;
  orderStatus: string;
}

export async function submitDeliveryProof(
  orderId: string,
  riderId: string,
  input: SubmitProofInput,
  deps: ProofDeps = {},
): Promise<SubmitProofResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.status !== 'IN_TRANSIT' && order.status !== 'RE_ATTEMPT') {
    throw conflict(`Proof requires an in-transit order (got ${order.status})`, {
      code: 'INVALID_PROOF_STATE',
      status: order.status,
    });
  }

  if (input.type === 'OTP') {
    const otp = (input.otp ?? '').trim();
    if (!/^\d{4,8}$/.test(otp)) throw badRequest('otp must be 4–8 digits');
    const existing = await repo.getDeliveryProof(orderId);
    if (!existing || existing.type !== 'OTP' || !existing.otpHash) {
      throw conflict('No OTP challenge for this order', { code: 'OTP_NOT_REQUESTED' });
    }
    if (existing.status === 'FAILED' || existing.attempts >= MAX_PROOF_ATTEMPTS) {
      throw conflict('Too many incorrect attempts', { code: 'OTP_LOCKED' });
    }
    if (hashOtp(orderId, otp) !== existing.otpHash) {
      const attempts = await repo.incrementProofAttempts(orderId);
      if (attempts >= MAX_PROOF_ATTEMPTS) await repo.failDeliveryProof(orderId);
      throw conflict('Incorrect OTP', { code: 'OTP_INVALID', attempts });
    }
    await repo.verifyDeliveryProof(orderId);
  } else {
    if (input.type === 'PHOTO' && !input.photoUrl) {
      throw badRequest('photoUrl required for PHOTO proof');
    }
    await repo.upsertDeliveryProof({ orderId, riderId, type: input.type });
    await repo.verifyDeliveryProof(orderId, input.photoUrl);
  }

  const updated = await transitionOrder(orderId, 'DELIVERED', riderId, deps);
  if (!updated) throw conflict('Proof verified but delivery transition failed', { code: 'ORDER_TRANSITION_FAILED' });
  const proof = await repo.getDeliveryProof(orderId);
  if (!proof) throw notFound('DeliveryProof');
  return { proof, orderStatus: String(updated.status) };
}

export async function getDeliveryProof(orderId: string): Promise<repo.DeliveryProofRow | null> {
  return repo.getDeliveryProof(orderId);
}
