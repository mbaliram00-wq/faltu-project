/**
 * Proof of delivery (Phase 4) — OTP / photo / signature.
 * OTP is generated server-side, hashed at rest, and sent to the buyer through
 * the notifier seam; the rider never sees it. A verified proof transitions the
 * order to DELIVERED (the transition itself is the durable record).
 */
import { createHash, randomInt } from 'node:crypto';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as repo from './repository.js';
import { transitionOrder } from './service.js';
export const DELIVERY_OTP_LENGTH = 4;
export const MAX_PROOF_ATTEMPTS = 5;
export function hashOtp(orderId, otp) {
    return createHash('sha256').update(`${orderId}:${otp}`).digest('hex');
}
export function generateOtp() {
    return String(randomInt(0, 10 ** DELIVERY_OTP_LENGTH)).padStart(DELIVERY_OTP_LENGTH, '0');
}
export async function requestDeliveryOtp(orderId, riderId, deps = {}) {
    const order = await repo.findOrderById(orderId);
    if (!order)
        throw notFound('Order');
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
        }
        catch {
            // Proof challenge still stands; fall through to the dev fallback.
        }
    }
    const isProd = typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production';
    return isProd ? { proof, delivered: false } : { proof, delivered: false, devOtp: otp };
}
export async function submitDeliveryProof(orderId, riderId, input, deps = {}) {
    const order = await repo.findOrderById(orderId);
    if (!order)
        throw notFound('Order');
    if (order.status !== 'IN_TRANSIT' && order.status !== 'RE_ATTEMPT') {
        throw conflict(`Proof requires an in-transit order (got ${order.status})`, {
            code: 'INVALID_PROOF_STATE',
            status: order.status,
        });
    }
    if (input.type === 'OTP') {
        const otp = (input.otp ?? '').trim();
        if (!/^\d{4,8}$/.test(otp))
            throw badRequest('otp must be 4–8 digits');
        const existing = await repo.getDeliveryProof(orderId);
        if (!existing || existing.type !== 'OTP' || !existing.otpHash) {
            throw conflict('No OTP challenge for this order', { code: 'OTP_NOT_REQUESTED' });
        }
        if (existing.status === 'FAILED' || existing.attempts >= MAX_PROOF_ATTEMPTS) {
            throw conflict('Too many incorrect attempts', { code: 'OTP_LOCKED' });
        }
        if (hashOtp(orderId, otp) !== existing.otpHash) {
            const attempts = await repo.incrementProofAttempts(orderId);
            if (attempts >= MAX_PROOF_ATTEMPTS)
                await repo.failDeliveryProof(orderId);
            throw conflict('Incorrect OTP', { code: 'OTP_INVALID', attempts });
        }
        await repo.verifyDeliveryProof(orderId);
    }
    else {
        if (input.type === 'PHOTO' && !input.photoUrl) {
            throw badRequest('photoUrl required for PHOTO proof');
        }
        await repo.upsertDeliveryProof({ orderId, riderId, type: input.type });
        await repo.verifyDeliveryProof(orderId, input.photoUrl);
    }
    const updated = await transitionOrder(orderId, 'DELIVERED', riderId, deps);
    if (!updated)
        throw conflict('Proof verified but delivery transition failed', { code: 'ORDER_TRANSITION_FAILED' });
    const proof = await repo.getDeliveryProof(orderId);
    if (!proof)
        throw notFound('DeliveryProof');
    return { proof, orderStatus: String(updated.status) };
}
export async function getDeliveryProof(orderId) {
    return repo.getDeliveryProof(orderId);
}
//# sourceMappingURL=proof.js.map