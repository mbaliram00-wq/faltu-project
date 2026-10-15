import { createHmac, timingSafeEqual } from 'node:crypto';
/** HMAC-SHA256 hex digest of raw body (Razorpay-style webhook signature). */
export function hmacSha256Hex(rawBody, secret) {
    return createHmac('sha256', secret).update(rawBody).digest('hex');
}
/** Constant-time string equality (secret comparisons must not leak timing). */
export function safeEqual(a, b) {
    const ba = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    return ba.length === bb.length && timingSafeEqual(ba, bb);
}
/** Constant-time compare of hex signature to expected HMAC. */
export function verifyHmacSignature(rawBody, signature, secret) {
    if (!rawBody || !signature || !secret)
        return false;
    const expected = hmacSha256Hex(rawBody, secret);
    try {
        const a = Buffer.from(expected, 'utf8');
        const b = Buffer.from(signature, 'utf8');
        return a.length === b.length && timingSafeEqual(a, b);
    }
    catch {
        return false;
    }
}
/**
 * Accept shared secret OR valid Razorpay HMAC using the same webhook secret.
 * At least one valid method required.
 */
export function authorizeWebhook(webhookSecret, auth) {
    if (auth.preVerified)
        return true;
    if (!webhookSecret)
        return false;
    if (auth.sharedSecret && safeEqual(auth.sharedSecret, webhookSecret))
        return true;
    if (auth.razorpaySignature && auth.rawBody) {
        return verifyHmacSignature(auth.rawBody, auth.razorpaySignature, webhookSecret);
    }
    return false;
}
//# sourceMappingURL=webhook-auth.js.map