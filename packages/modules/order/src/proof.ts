/**
 * Proof of delivery (Phase 4) — OTP / photo / signature.
 * OTP is generated server-side, hashed at rest, and sent to the buyer through
 * the notifier seam; the rider never sees it. A verified proof transitions the
 * order to DELIVERED (the transition itself is the durable record).
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as repo from './repository.js';
import { requiredProofType } from './proof-policy.js';
import { transitionOrder, type OrderServiceDeps } from './service.js';

export const DELIVERY_OTP_LENGTH = 4;
export const MAX_PROOF_ATTEMPTS = 5;

export type ProofType = 'OTP' | 'PHOTO' | 'SIGNATURE';

export interface DeliveryOtpNotice {
  orderId: string;
  buyerId: string;
  otp: string;
}

export function hashOtp(orderId: string, otp: string): string {
  return createHash('sha256').update(`${orderId}:${otp}`).digest('hex');
}

export function generateOtp(): string {
  return String(randomInt(0, 10 ** DELIVERY_OTP_LENGTH)).padStart(DELIVERY_OTP_LENGTH, '0');
}

/**
 * Public proof projection. Never expose the low-entropy OTP digest or the
 * single-use challenge nonce; both are internal authentication material.
 */
export type PublicDeliveryProof = Omit<repo.DeliveryProofRow, 'otpHash' | 'requestedNonce'>;

export function toPublicDeliveryProof(proof: repo.DeliveryProofRow): PublicDeliveryProof {
  const safeProof = { ...proof };
  Reflect.deleteProperty(safeProof, 'otpHash');
  Reflect.deleteProperty(safeProof, 'requestedNonce');
  return safeProof as PublicDeliveryProof;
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

export const OTP_CHALLENGE_TTL_MS = 10 * 60 * 1000;

export async function requestDeliveryOtp(
  orderId: string,
  riderId: string,
  deps: ProofDeps = {},
): Promise<RequestOtpResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.status !== 'IN_TRANSIT' && order.status !== 'RE_ATTEMPT') {
    throw conflict(`Proof requires an in-transit order (got ${order.status})`, {
      code: 'INVALID_PROOF_STATE',
      status: order.status,
    });
  }
  const existing = await repo.getDeliveryProof(orderId);
  // Replay protection: a verified proof cannot be re-challenged.
  if (existing && existing.status === 'VERIFIED') {
    throw conflict('Delivery proof already verified', { code: 'PROOF_COMPLETE' });
  }
  // If a challenge is still live, do not regenerate it (this would reset the
  // brute-force budget and let a rider farm fresh codes). Re-send only.
  const now = Date.now();
  const stillLive = existing && existing.status === 'PENDING' && existing.expiresAt && new Date(existing.expiresAt).getTime() > now;
  if (stillLive) {
    if (deps.notifyDeliveryOtp) {
      // re-send is not possible without the plaintext code, so we issue a
      // fresh challenge only if the old one is expired/locked. Otherwise
      // return the existing challenge (no new code).
      return { proof: existing!, delivered: false };
    }
    return { proof: existing!, delivered: false };
  }
  const otp = generateOtp();
  const nonce = randomBytes(12).toString('hex');
  const expiresAt = new Date(now + OTP_CHALLENGE_TTL_MS);
  const proof = await repo.upsertDeliveryProof({
    orderId,
    riderId,
    type: 'OTP',
    otpHash: hashOtp(orderId, otp),
    requestedNonce: nonce,
    expiresAt,
    resetAttempts: false,
  });
  let delivered = false;
  if (deps.notifyDeliveryOtp) {
    try {
      await deps.notifyDeliveryOtp({ orderId, buyerId: order.buyerId, otp });
      delivered = true;
    } catch {
      // The challenge remains valid; development can still use the returned
      // OTP, while production never exposes it in the API response.
    }
  }
  const isProd = typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production';
  return isProd
    ? { proof, delivered }
    : { proof, delivered, devOtp: otp };
}

export interface SubmitProofInput {
  type: ProofType;
  otp?: string;
  /**
   * Server-issued evidence id from POST /orders/:id/delivery-proof/photo.
   * Arbitrary URLs are never accepted.
   */
  photoId?: string;
  contentType?: string;
}

export type ProofDeps = OrderServiceDeps & {
  /** Buyer OTP delivery (notification module). Missing → dev fallback below. */
  notifyDeliveryOtp?: (notice: DeliveryOtpNotice) => Promise<void>;
  /**
   * Server-side evidence storage (the @faltu/modules/images seam). When absent,
   * PHOTO/SIGNATURE proof is unavailable rather than falling back to a URL.
   */
  uploadProofEvidence?: (input: { orderId: string; bytes: Buffer; contentType?: string }) => Promise<{ url: string; id: string }>;
  resolveProofEvidence?: (id: string) => Promise<{ orderId: string } | null>;
};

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

  // Server-authoritative policy: COD and high-value orders require an OTP.
  // A PHOTO/SIGNATURE submission for such an order is refused.
  const required = requiredProofType(order);
  if (required === 'OTP' && input.type !== 'OTP') {
    throw conflict('OTP proof is required for this order', {
      code: 'OTP_REQUIRED_FOR_ORDER',
      required: 'OTP',
      provided: input.type,
    });
  }

  // Evidence-required orders (COD/high-value) accept only OTP.
  // For PHOTO/SIGNATURE: the evidence must come from the server-owned upload
  // path — an arbitrary rider-supplied URL is never trusted.

  if (input.type === 'OTP') {
    const otp = (input.otp ?? '').trim();
    if (!/^\d{4,8}$/.test(otp)) throw badRequest('otp must be 4–8 digits');
    const existing = await repo.getDeliveryProof(orderId);
    if (!existing || existing.type !== 'OTP' || !existing.otpHash) {
      throw conflict('No OTP challenge for this order', { code: 'OTP_NOT_REQUESTED' });
    }
    if (existing.status === 'VERIFIED') {
      throw conflict('Delivery proof already verified', { code: 'PROOF_COMPLETE' });
    }
    if (existing.status === 'FAILED' || existing.attempts >= MAX_PROOF_ATTEMPTS) {
      throw conflict('Too many incorrect attempts', { code: 'OTP_LOCKED' });
    }
    if (existing.expiresAt && new Date(existing.expiresAt).getTime() < Date.now()) {
      throw conflict('OTP challenge expired — request a new code', { code: 'OTP_EXPIRED' });
    }
    if (hashOtp(orderId, otp) !== existing.otpHash) {
      const attempts = await repo.incrementProofAttempts(orderId);
      if (attempts >= MAX_PROOF_ATTEMPTS) await repo.failDeliveryProof(orderId);
      throw conflict('Incorrect OTP', { code: 'OTP_INVALID', attempts });
    }
    await repo.verifyDeliveryProof(orderId);
  } else if (input.type === 'PHOTO' || input.type === 'SIGNATURE') {
    // Server-authoritative policy: photo/signature proof is only permitted when
    // the feature flag is on AND evidence is server-stored. Otherwise only OTP
    // may close the delivery.
    const photoProofAllowed = deps.isFeatureEnabled
      ? await deps.isFeatureEnabled('photo_delivery_proof')
      : false;
    if (!photoProofAllowed) {
      throw conflict('Photo/signature proof is not enabled for this deployment', {
        code: 'PROOF_TYPE_DISABLED',
      });
    }
    // Evidence must be server-owned and order-associated. The rider uploads
    // via POST /orders/:id/delivery-proof/photo first and submits the returned
    // id — an arbitrary URL is never accepted.
    const photoId = (input.photoId ?? '').trim();
    if (!photoId) {
      throw badRequest('photoId from the server upload is required for PHOTO/SIGNATURE proof', {
        code: 'EVIDENCE_REQUIRED',
      });
    }
    if (!deps.resolveProofEvidence) {
      throw conflict('Evidence resolution is not configured', { code: 'EVIDENCE_UPLOAD_UNAVAILABLE' });
    }
    const record = await deps.resolveProofEvidence(photoId);
    if (!record || record.orderId !== orderId) {
      throw conflict('Evidence is not associated with this order', { code: 'EVIDENCE_OWNER_MISMATCH' });
    }
    await repo.upsertDeliveryProof({
      orderId,
      riderId,
      type: input.type,
      otpHash: null,
    });
    await repo.verifyDeliveryProof(orderId, `/orders/${orderId}/delivery-proof/photo/${photoId}`);
  } else {
    throw badRequest('Unknown proof type', { code: 'UNKNOWN_PROOF_TYPE' });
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
