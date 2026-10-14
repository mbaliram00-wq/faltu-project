import { createHmac, timingSafeEqual } from 'node:crypto';
async function fetchRazorpay(config, path, init = {}) {
    const url = `${config.apiBase}${path}`;
    const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
    const res = await fetch(url, {
        ...init,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${auth}`,
            ...init.headers,
        },
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: { description: 'Unknown error' } }));
        throw new Error(`Razorpay ${res.status}: ${err.error?.description ?? res.statusText}`);
    }
    return res.json();
}
export function createRazorpayProvider(config) {
    return {
        async createOrder(amountPaisa, receipt, notes = {}) {
            return fetchRazorpay(config, '/orders', {
                method: 'POST',
                body: JSON.stringify({
                    amount: amountPaisa,
                    currency: 'INR',
                    receipt,
                    notes,
                }),
            });
        },
        async fetchOrder(orderId) {
            return fetchRazorpay(config, `/orders/${orderId}`);
        },
        async fetchPayment(paymentId) {
            return fetchRazorpay(config, `/payments/${paymentId}`);
        },
        async createRefund(paymentId, amountPaisa, notes = {}, idempotencyKey) {
            const headers = {};
            if (idempotencyKey)
                headers['Idempotency-Key'] = idempotencyKey;
            return fetchRazorpay(config, `/payments/${paymentId}/refund`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    amount: amountPaisa,
                    notes,
                }),
            });
        },
        /** Payouts API (C1.6): transfer to a fund account, idempotent by reference_id. */
        async createPayout(params) {
            return fetchRazorpay(config, '/payouts', {
                method: 'POST',
                body: JSON.stringify({
                    fund_account_id: params.fundAccountId,
                    amount: params.amount,
                    currency: params.currency,
                    mode: params.mode,
                    purpose: params.purpose,
                    narration: params.narration,
                    reference_id: params.idempotencyKey,
                }),
            });
        },
        verifyWebhookSignature(rawBody, signature) {
            if (!rawBody || !signature || !config.webhookSecret)
                return false;
            const expected = createHmac('sha256', config.webhookSecret).update(rawBody).digest('hex');
            try {
                const a = Buffer.from(expected, 'utf8');
                const b = Buffer.from(signature, 'utf8');
                return a.length === b.length && timingSafeEqual(a, b);
            }
            catch {
                return false;
            }
        },
        parseWebhookEvent(body) {
            const b = body;
            if (!b.event || !b.payload)
                return null;
            return { event: b.event, payload: b.payload };
        },
    };
}
//# sourceMappingURL=razorpay.js.map