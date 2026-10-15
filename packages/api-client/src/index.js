export class ApiError extends Error {
    status;
    code;
    details;
    constructor(status, code, message, details) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
export const CANCEL_REASON_CODES = [
    'CHANGED_MIND',
    'FOUND_CHEAPER',
    'TOO_SLOW',
    'DUPLICATE',
    'OTHER',
];
export const RETURN_REASON_CODES = [
    'DAMAGED',
    'WRONG_ITEM',
    'EXPIRED',
    'UNDERWEIGHT',
    'MISSING',
    'QUALITY',
    'OTHER',
];
export const SUPPORT_CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'];
export const SUPPORT_INTENTS = [
    'refund',
    'order_status',
    'delivery',
    'payment',
    'account',
    'product',
    'other',
];
export function createApiClient(options) {
    const baseUrl = options.baseUrl.replace(/\/$/, '');
    const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    async function request(method, path, body, headers, signal) {
        const allHeaders = {
            Accept: 'application/json',
            ...headers,
        };
        if (body !== undefined) {
            allHeaders['Content-Type'] = 'application/json';
        }
        const token = options.getToken ? await options.getToken() : null;
        if (token) {
            allHeaders.Authorization = `Bearer ${token}`;
        }
        // CSRF: read faltu_csrf cookie and attach for state-mutating requests
        if (method !== 'GET' && method !== 'HEAD') {
            const csrf = typeof globalThis !== 'undefined' && typeof globalThis.document !== 'undefined'
                ? globalThis.document.cookie.split('; ').find((c) => c.startsWith('faltu_csrf='))?.split('=').slice(1).join('=')
                : undefined;
            if (csrf)
                allHeaders['x-csrf-token'] = csrf;
        }
        const res = await fetchImpl(`${baseUrl}${path}`, {
            method,
            headers: allHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal,
        });
        const text = await res.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            }
            catch {
                data = { raw: text };
            }
        }
        if (!res.ok) {
            const err = data;
            const code = err?.error?.code ?? 'HTTP_ERROR';
            const message = err?.error?.message ?? (res.statusText || `HTTP ${res.status}`);
            // 401: notify caller (token refresh) then retry once.
            // onUnauthorized fires only when this request SENT a bearer token —
            // a 401 for an anonymous request means "sign in required", not "session
            // dead". Firing it there let a pre-boot request's 401 land after the
            // stored token loaded and wipe a healthy session (restart race seen in
            // grocery persistence E2E: catalog search then 401s forever).
            // The retry still runs for anonymous 401s: it heals when the token
            // finished loading mid-flight.
            if (res.status === 401 && options.onUnauthorized) {
                if (token)
                    await options.onUnauthorized();
                const retryToken = options.getToken ? await options.getToken() : null;
                const retryHeaders = { ...allHeaders };
                if (retryToken)
                    retryHeaders.Authorization = `Bearer ${retryToken}`;
                const retryRes = await fetchImpl(`${baseUrl}${path}`, { method, headers: retryHeaders, body: body === undefined ? undefined : JSON.stringify(body), signal });
                if (retryRes.ok) {
                    const retryText = await retryRes.text();
                    return (retryText ? JSON.parse(retryText) : null);
                }
            }
            throw new ApiError(res.status, code, message, err?.error?.details);
        }
        return data;
    }
    return {
        baseUrl,
        health: () => request('GET', '/health'),
        me: () => request('GET', '/me'),
        updateMe: (input) => request('PATCH', '/me', input),
        listOrders: (opts) => {
            const params = new URLSearchParams();
            if (opts?.buyerId)
                params.set('buyerId', opts.buyerId);
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.minTotalPaisa !== undefined) {
                params.set('minTotalPaisa', String(opts.minTotalPaisa));
            }
            if (opts?.maxTotalPaisa !== undefined) {
                params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
            }
            if (opts?.storeId)
                params.set('storeId', opts.storeId);
            if (opts?.since)
                params.set('since', opts.since);
            if (opts?.until)
                params.set('until', opts.until);
            if (opts?.statusPrefix)
                params.set('statusPrefix', opts.statusPrefix);
            if (opts?.updatedSince)
                params.set('updatedSince', opts.updatedSince);
            if (opts?.updatedUntil)
                params.set('updatedUntil', opts.updatedUntil);
            if (opts?.storeIdPrefix)
                params.set('storeIdPrefix', opts.storeIdPrefix);
            if (opts?.buyerIdPrefix)
                params.set('buyerIdPrefix', opts.buyerIdPrefix);
            if (opts?.statusSuffix)
                params.set('statusSuffix', opts.statusSuffix);
            if (opts?.storeIdSuffix)
                params.set('storeIdSuffix', opts.storeIdSuffix);
            if (opts?.buyerIdSuffix)
                params.set('buyerIdSuffix', opts.buyerIdSuffix);
            if (opts?.excludeStatus)
                params.set('excludeStatus', opts.excludeStatus);
            if (opts?.excludeStatusPrefix)
                params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
            if (opts?.excludeStatusSuffix)
                params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
            if (opts?.excludeBuyerIdPrefix)
                params.set('excludeBuyerIdPrefix', opts.excludeBuyerIdPrefix);
            if (opts?.excludeBuyerIdSuffix)
                params.set('excludeBuyerIdSuffix', opts.excludeBuyerIdSuffix);
            if (opts?.excludeStatusContains)
                params.set('excludeStatusContains', opts.excludeStatusContains);
            if (opts?.storeIdContains)
                params.set('storeIdContains', opts.storeIdContains);
            if (opts?.buyerIdContains)
                params.set('buyerIdContains', opts.buyerIdContains);
            if (opts?.statusContains)
                params.set('statusContains', opts.statusContains);
            if (opts?.excludeStoreIdContains)
                params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
            if (opts?.excludeBuyerIdContains)
                params.set('excludeBuyerIdContains', opts.excludeBuyerIdContains);
            if (opts?.excludeStoreId)
                params.set('excludeStoreId', opts.excludeStoreId);
            if (opts?.excludeBuyerId)
                params.set('excludeBuyerId', opts.excludeBuyerId);
            if (opts?.excludeStoreIdPrefix)
                params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
            if (opts?.excludeStoreIdSuffix)
                params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/orders${q}`);
        },
        getOrder: (id, opts) => {
            const params = new URLSearchParams();
            if (opts?.includeEvents)
                params.set('includeEvents', 'true');
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/orders/${id}${q}`);
        },
        getOrderEvents: (id, opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/orders/${id}/events${q}`);
        },
        getOrderTimeline: (id, opts) => {
            const params = new URLSearchParams();
            if (opts?.eventsLimit !== undefined)
                params.set('eventsLimit', String(opts.eventsLimit));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/orders/${id}/timeline${q}`);
        },
        updateOrderNote: (orderId, deliveryNote, opts) => request('PATCH', `/orders/${orderId}/note`, {
            deliveryNote,
            ...(opts?.code ? { code: opts.code } : {}),
        }),
        addOrderTip: (orderId, tipPaisa) => request('POST', `/orders/${orderId}/tip`, {
            tipPaisa,
        }),
        updateOrderTip: (orderId, tipPaisa) => request('PATCH', `/orders/${orderId}/tip`, {
            tipPaisa,
        }),
        deleteOrderTip: (orderId) => request('DELETE', `/orders/${orderId}/tip`),
        rateOrder: (orderId, input) => request('POST', `/orders/${orderId}/rating`, input),
        getOrderRating: (orderId) => request('GET', `/orders/${orderId}/rating`),
        deleteOrderRating: (orderId) => request('DELETE', `/orders/${orderId}/rating`),
        updateOrderRating: (orderId, input) => request('PATCH', `/orders/${orderId}/rating`, input),
        createOrder: (input, opts) => request('POST', '/orders', input, opts?.idempotencyKey !== undefined
            ? { 'Idempotency-Key': opts.idempotencyKey }
            : undefined),
        transitionOrderStatus: (id, status, reason) => request('PATCH', `/orders/${id}/status`, reason != null ? { status, reason } : { status }),
        substituteOrderItem: (orderId, body) => request('POST', `/orders/${orderId}/substitute`, body),
        suggestSubstituteCandidates: (orderId, productId) => request('GET', `/orders/${orderId}/substitute-candidates?productId=${encodeURIComponent(productId)}`),
        addOrderItems: (orderId, items) => request('POST', `/orders/${orderId}/items`, { items }),
        completeOrderReturn: (orderId) => request('POST', `/orders/${orderId}/return/complete`),
        cancelOrder: (orderId, opts) => {
            const body = {};
            if (opts?.reason)
                body.reason = opts.reason;
            if (opts?.code)
                body.code = opts.code;
            return request('POST', `/orders/${orderId}/cancel`, Object.keys(body).length ? body : {});
        },
        settleOrder: (orderId) => request('POST', `/orders/${orderId}/settle`),
        createPaymentCheckout: (orderId, opts) => request('POST', '/payments/checkout', {
            orderId,
            ...(opts?.amountPaisa !== undefined ? { amountPaisa: opts.amountPaisa } : {}),
            ...(opts?.provider !== undefined ? { provider: opts.provider } : {}),
        }, opts?.idempotencyKey !== undefined
            ? { 'Idempotency-Key': opts.idempotencyKey }
            : undefined),
        getPayment: (id) => request('GET', `/payments/${id}`),
        getPaymentByOrder: (orderId) => request('GET', `/payments/by-order/${orderId}`),
        listPayments: (opts) => {
            const params = new URLSearchParams();
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.provider)
                params.set('provider', opts.provider);
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.minAmountPaisa !== undefined) {
                params.set('minAmountPaisa', String(opts.minAmountPaisa));
            }
            if (opts?.maxAmountPaisa !== undefined) {
                params.set('maxAmountPaisa', String(opts.maxAmountPaisa));
            }
            if (opts?.userId)
                params.set('userId', opts.userId);
            if (opts?.since)
                params.set('since', opts.since);
            if (opts?.until)
                params.set('until', opts.until);
            if (opts?.orderId)
                params.set('orderId', opts.orderId);
            if (opts?.providerPrefix)
                params.set('providerPrefix', opts.providerPrefix);
            if (opts?.hasGatewayTx !== undefined) {
                params.set('hasGatewayTx', String(opts.hasGatewayTx));
            }
            if (opts?.statusPrefix)
                params.set('statusPrefix', opts.statusPrefix);
            if (opts?.orderIdPrefix)
                params.set('orderIdPrefix', opts.orderIdPrefix);
            if (opts?.userIdPrefix)
                params.set('userIdPrefix', opts.userIdPrefix);
            if (opts?.gatewayTxIdPrefix)
                params.set('gatewayTxIdPrefix', opts.gatewayTxIdPrefix);
            if (opts?.providerSuffix)
                params.set('providerSuffix', opts.providerSuffix);
            if (opts?.statusSuffix)
                params.set('statusSuffix', opts.statusSuffix);
            if (opts?.updatedSince)
                params.set('updatedSince', opts.updatedSince);
            if (opts?.updatedUntil)
                params.set('updatedUntil', opts.updatedUntil);
            if (opts?.userIdSuffix)
                params.set('userIdSuffix', opts.userIdSuffix);
            if (opts?.excludeUserId)
                params.set('excludeUserId', opts.excludeUserId);
            if (opts?.excludeUserIdPrefix)
                params.set('excludeUserIdPrefix', opts.excludeUserIdPrefix);
            if (opts?.excludeUserIdSuffix)
                params.set('excludeUserIdSuffix', opts.excludeUserIdSuffix);
            if (opts?.excludeUserIdContains)
                params.set('excludeUserIdContains', opts.excludeUserIdContains);
            if (opts?.userIdContains)
                params.set('userIdContains', opts.userIdContains);
            if (opts?.orderIdSuffix)
                params.set('orderIdSuffix', opts.orderIdSuffix);
            if (opts?.excludeOrderIdPrefix)
                params.set('excludeOrderIdPrefix', opts.excludeOrderIdPrefix);
            if (opts?.excludeOrderIdSuffix)
                params.set('excludeOrderIdSuffix', opts.excludeOrderIdSuffix);
            if (opts?.excludeOrderIdContains)
                params.set('excludeOrderIdContains', opts.excludeOrderIdContains);
            if (opts?.orderIdContains)
                params.set('orderIdContains', opts.orderIdContains);
            if (opts?.excludeStatus)
                params.set('excludeStatus', opts.excludeStatus);
            if (opts?.excludeStatusPrefix)
                params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
            if (opts?.gatewayTxIdSuffix)
                params.set('gatewayTxIdSuffix', opts.gatewayTxIdSuffix);
            if (opts?.excludeGatewayTxIdPrefix)
                params.set('excludeGatewayTxIdPrefix', opts.excludeGatewayTxIdPrefix);
            if (opts?.excludeGatewayTxIdSuffix)
                params.set('excludeGatewayTxIdSuffix', opts.excludeGatewayTxIdSuffix);
            if (opts?.excludeGatewayTxIdContains)
                params.set('excludeGatewayTxIdContains', opts.excludeGatewayTxIdContains);
            if (opts?.gatewayTxIdContains)
                params.set('gatewayTxIdContains', opts.gatewayTxIdContains);
            if (opts?.statusContains)
                params.set('statusContains', opts.statusContains);
            if (opts?.excludeOrderId)
                params.set('excludeOrderId', opts.excludeOrderId);
            if (opts?.excludeStatusContains)
                params.set('excludeStatusContains', opts.excludeStatusContains);
            if (opts?.excludeStatusSuffix)
                params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
            if (opts?.excludeProvider)
                params.set('excludeProvider', opts.excludeProvider);
            if (opts?.excludeProviderPrefix)
                params.set('excludeProviderPrefix', opts.excludeProviderPrefix);
            if (opts?.excludeProviderSuffix)
                params.set('excludeProviderSuffix', opts.excludeProviderSuffix);
            if (opts?.excludeProviderContains)
                params.set('excludeProviderContains', opts.excludeProviderContains);
            if (opts?.providerContains)
                params.set('providerContains', opts.providerContains);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/payments${q}`);
        },
        confirmPayment: (id, gatewayTxId) => request('POST', `/payments/${id}/confirm`, { gatewayTxId }),
        refundPayment: (id) => request('POST', `/payments/${id}/refund`),
        getRefundAdvice: (id, reason) => {
            const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
            return request(`GET`, `/payments/${id}/refund-advice${q}`);
        },
        confirmPaymentWebhook: async (paymentId, gatewayTxId, webhookSecret) => {
            const headers = {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'x-webhook-secret': webhookSecret,
            };
            const res = await fetchImpl(`${baseUrl}/payments/webhook`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ paymentId, gatewayTxId }),
            });
            const text = await res.text();
            let data = null;
            if (text) {
                try {
                    data = JSON.parse(text);
                }
                catch {
                    data = { raw: text };
                }
            }
            if (!res.ok) {
                const err = data;
                throw new ApiError(res.status, err?.error?.code ?? 'HTTP_ERROR', err?.error?.message ?? res.statusText, err?.error?.details);
            }
            return data;
        },
        getInventory: (storeId, productId) => request('GET', `/inventory/${storeId}/${productId}`),
        listStoreInventory: (storeId, opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.inStock)
                params.set('inStock', 'true');
            if (opts?.maxAvailable !== undefined) {
                params.set('maxAvailable', String(opts.maxAvailable));
            }
            if (opts?.minAvailable !== undefined) {
                params.set('minAvailable', String(opts.minAvailable));
            }
            if (opts?.reservedOnly)
                params.set('reservedOnly', 'true');
            if (opts?.productIdPrefix)
                params.set('productIdPrefix', opts.productIdPrefix);
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.maxReserved !== undefined) {
                params.set('maxReserved', String(opts.maxReserved));
            }
            if (opts?.minReserved !== undefined) {
                params.set('minReserved', String(opts.minReserved));
            }
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.productIdSuffix)
                params.set('productIdSuffix', opts.productIdSuffix);
            if (opts?.consumedOnly)
                params.set('consumedOnly', 'true');
            if (opts?.minConsumed !== undefined) {
                params.set('minConsumed', String(opts.minConsumed));
            }
            if (opts?.maxConsumed !== undefined) {
                params.set('maxConsumed', String(opts.maxConsumed));
            }
            if (opts?.productId)
                params.set('productId', opts.productId);
            if (opts?.zeroAvailable)
                params.set('zeroAvailable', 'true');
            if (opts?.zeroReserved)
                params.set('zeroReserved', 'true');
            if (opts?.zeroConsumed)
                params.set('zeroConsumed', 'true');
            if (opts?.zeroTotal)
                params.set('zeroTotal', 'true');
            if (opts?.hasStock)
                params.set('hasStock', 'true');
            if (opts?.positiveAvailable)
                params.set('positiveAvailable', 'true');
            if (opts?.positiveReserved)
                params.set('positiveReserved', 'true');
            if (opts?.minTotal !== undefined)
                params.set('minTotal', String(opts.minTotal));
            if (opts?.maxTotal !== undefined)
                params.set('maxTotal', String(opts.maxTotal));
            if (opts?.productIdContains)
                params.set('productIdContains', opts.productIdContains);
            if (opts?.notInStock)
                params.set('notInStock', 'true');
            if (opts?.exactTotal !== undefined)
                params.set('exactTotal', String(opts.exactTotal));
            if (opts?.exactReserved !== undefined)
                params.set('exactReserved', String(opts.exactReserved));
            if (opts?.exactAvailable !== undefined)
                params.set('exactAvailable', String(opts.exactAvailable));
            if (opts?.exactConsumed !== undefined)
                params.set('exactConsumed', String(opts.exactConsumed));
            if (opts?.excludeProductId)
                params.set('excludeProductId', opts.excludeProductId);
            if (opts?.excludeProductIdPrefix)
                params.set('excludeProductIdPrefix', opts.excludeProductIdPrefix);
            if (opts?.excludeProductIdSuffix)
                params.set('excludeProductIdSuffix', opts.excludeProductIdSuffix);
            if (opts?.excludeProductIdContains)
                params.set('excludeProductIdContains', opts.excludeProductIdContains);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/inventory/${storeId}${q}`);
        },
        restockInventory: (storeId, productId, quantity) => request('POST', `/inventory/${storeId}/${productId}/restock`, { quantity }),
        postInventoryCount: (storeId, lines) => request('POST', `/inventory/${storeId}/count`, { lines }),
        listStoreProducts: (storeId, opts) => {
            const params = new URLSearchParams();
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.category)
                params.set('category', opts.category);
            if (opts?.categoryPrefix)
                params.set('categoryPrefix', opts.categoryPrefix);
            if (opts?.categorySuffix)
                params.set('categorySuffix', opts.categorySuffix);
            if (opts?.namePrefix)
                params.set('namePrefix', opts.namePrefix);
            if (opts?.nameSuffix)
                params.set('nameSuffix', opts.nameSuffix);
            if (opts?.descriptionPrefix)
                params.set('descriptionPrefix', opts.descriptionPrefix);
            if (opts?.descriptionSuffix)
                params.set('descriptionSuffix', opts.descriptionSuffix);
            if (opts?.hasCategory !== undefined) {
                params.set('hasCategory', String(opts.hasCategory));
            }
            if (opts?.hasDescription !== undefined) {
                params.set('hasDescription', String(opts.hasDescription));
            }
            if (opts?.inStock)
                params.set('inStock', 'true');
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.minPricePaisa !== undefined) {
                params.set('minPricePaisa', String(opts.minPricePaisa));
            }
            if (opts?.maxPricePaisa !== undefined) {
                params.set('maxPricePaisa', String(opts.maxPricePaisa));
            }
            if (opts?.excludeCategory)
                params.set('excludeCategory', opts.excludeCategory);
            if (opts?.excludeCategoryPrefix)
                params.set('excludeCategoryPrefix', opts.excludeCategoryPrefix);
            if (opts?.excludeCategorySuffix)
                params.set('excludeCategorySuffix', opts.excludeCategorySuffix);
            if (opts?.excludeCategoryContains)
                params.set('excludeCategoryContains', opts.excludeCategoryContains);
            if (opts?.nameContains)
                params.set('nameContains', opts.nameContains);
            if (opts?.categoryContains)
                params.set('categoryContains', opts.categoryContains);
            if (opts?.descriptionContains)
                params.set('descriptionContains', opts.descriptionContains);
            if (opts?.excludeNameContains)
                params.set('excludeNameContains', opts.excludeNameContains);
            if (opts?.excludeDescriptionContains) {
                params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
            }
            if (opts?.description)
                params.set('description', opts.description);
            if (opts?.excludeDescription)
                params.set('excludeDescription', opts.excludeDescription);
            if (opts?.excludeDescriptionPrefix)
                params.set('excludeDescriptionPrefix', opts.excludeDescriptionPrefix);
            if (opts?.excludeDescriptionSuffix)
                params.set('excludeDescriptionSuffix', opts.excludeDescriptionSuffix);
            if (opts?.excludeNamePrefix)
                params.set('excludeNamePrefix', opts.excludeNamePrefix);
            if (opts?.excludeNameSuffix)
                params.set('excludeNameSuffix', opts.excludeNameSuffix);
            if (opts?.productId)
                params.set('productId', opts.productId);
            if (opts?.productIdPrefix)
                params.set('productIdPrefix', opts.productIdPrefix);
            if (opts?.productIdSuffix)
                params.set('productIdSuffix', opts.productIdSuffix);
            if (opts?.variantGroupId)
                params.set('variantGroupId', opts.variantGroupId);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/stores/${storeId}/products${q}`);
        },
        getProduct: (productId) => request('GET', `/products/${productId}`),
        createStoreProduct: (storeId, input) => request('POST', `/stores/${storeId}/products`, input),
        patchProduct: (productId, input) => request('PATCH', `/products/${productId}`, input),
        listStoreRecommendations: (storeId, opts) => {
            const params = new URLSearchParams();
            if (opts?.productId)
                params.set('productId', opts.productId);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/stores/${storeId}/recommendations${q}`);
        },
        getHomeFeed: () => request('GET', '/feed/home'),
        listStores: (opts) => {
            const params = new URLSearchParams();
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.minRating !== undefined)
                params.set('minRating', String(opts.minRating));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.hasRating !== undefined) {
                params.set('hasRating', String(opts.hasRating));
            }
            if (opts?.hasLocation !== undefined) {
                params.set('hasLocation', String(opts.hasLocation));
            }
            if (opts?.namePrefix)
                params.set('namePrefix', opts.namePrefix);
            if (opts?.locationPrefix)
                params.set('locationPrefix', opts.locationPrefix);
            if (opts?.maxRating !== undefined)
                params.set('maxRating', String(opts.maxRating));
            if (opts?.locationSuffix)
                params.set('locationSuffix', opts.locationSuffix);
            if (opts?.name)
                params.set('name', opts.name);
            if (opts?.location)
                params.set('location', opts.location);
            if (opts?.excludeLocation)
                params.set('excludeLocation', opts.excludeLocation);
            if (opts?.excludeNamePrefix)
                params.set('excludeNamePrefix', opts.excludeNamePrefix);
            if (opts?.excludeNameSuffix)
                params.set('excludeNameSuffix', opts.excludeNameSuffix);
            if (opts?.excludeLocationPrefix)
                params.set('excludeLocationPrefix', opts.excludeLocationPrefix);
            if (opts?.excludeLocationSuffix)
                params.set('excludeLocationSuffix', opts.excludeLocationSuffix);
            if (opts?.excludeLocationContains)
                params.set('excludeLocationContains', opts.excludeLocationContains);
            if (opts?.nameContains)
                params.set('nameContains', opts.nameContains);
            if (opts?.locationContains)
                params.set('locationContains', opts.locationContains);
            if (opts?.excludeNameContains)
                params.set('excludeNameContains', opts.excludeNameContains);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/stores${q}`);
        },
        getStore: (storeId) => request('GET', `/stores/${storeId}`),
        setStoreOpen: (storeId, isOpen) => request('PATCH', `/stores/${storeId}/open`, { isOpen }),
        setStoreIntake: (storeId, mode, resumeAt = null) => request('PATCH', `/stores/${storeId}/intake`, { mode, resumeAt }),
        scanStoreBarcode: (storeId, barcode) => request('GET', `/stores/${storeId}/scan?barcode=${encodeURIComponent(barcode)}`),
        listMyStores: () => request('GET', '/me/stores'),
        switchStore: (storeId) => request('POST', '/me/switch-store', { storeId }),
        getOrderPicklist: (orderId) => request('GET', `/orders/${orderId}/picklist`),
        setPickItemPickedQty: (orderId, productId, pickedQty) => request('PATCH', `/orders/${orderId}/picklist/item`, { productId, pickedQty }),
        searchCatalog: (storeId, opts) => {
            const params = new URLSearchParams({ storeId });
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.category)
                params.set('category', opts.category);
            if (opts?.categoryPrefix)
                params.set('categoryPrefix', opts.categoryPrefix);
            if (opts?.categorySuffix)
                params.set('categorySuffix', opts.categorySuffix);
            if (opts?.namePrefix)
                params.set('namePrefix', opts.namePrefix);
            if (opts?.nameSuffix)
                params.set('nameSuffix', opts.nameSuffix);
            if (opts?.descriptionPrefix)
                params.set('descriptionPrefix', opts.descriptionPrefix);
            if (opts?.descriptionSuffix)
                params.set('descriptionSuffix', opts.descriptionSuffix);
            if (opts?.hasCategory !== undefined) {
                params.set('hasCategory', String(opts.hasCategory));
            }
            if (opts?.hasDescription !== undefined) {
                params.set('hasDescription', String(opts.hasDescription));
            }
            if (opts?.inStock)
                params.set('inStock', 'true');
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.minPricePaisa !== undefined) {
                params.set('minPricePaisa', String(opts.minPricePaisa));
            }
            if (opts?.maxPricePaisa !== undefined) {
                params.set('maxPricePaisa', String(opts.maxPricePaisa));
            }
            if (opts?.excludeCategory)
                params.set('excludeCategory', opts.excludeCategory);
            if (opts?.excludeCategoryPrefix)
                params.set('excludeCategoryPrefix', opts.excludeCategoryPrefix);
            if (opts?.excludeCategorySuffix)
                params.set('excludeCategorySuffix', opts.excludeCategorySuffix);
            if (opts?.excludeCategoryContains)
                params.set('excludeCategoryContains', opts.excludeCategoryContains);
            if (opts?.nameContains)
                params.set('nameContains', opts.nameContains);
            if (opts?.categoryContains)
                params.set('categoryContains', opts.categoryContains);
            if (opts?.descriptionContains)
                params.set('descriptionContains', opts.descriptionContains);
            if (opts?.excludeNameContains)
                params.set('excludeNameContains', opts.excludeNameContains);
            if (opts?.excludeDescriptionContains) {
                params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
            }
            if (opts?.description)
                params.set('description', opts.description);
            if (opts?.excludeNamePrefix)
                params.set('excludeNamePrefix', opts.excludeNamePrefix);
            if (opts?.excludeNameSuffix)
                params.set('excludeNameSuffix', opts.excludeNameSuffix);
            if (opts?.productIdPrefix)
                params.set('productIdPrefix', opts.productIdPrefix);
            if (opts?.productIdSuffix)
                params.set('productIdSuffix', opts.productIdSuffix);
            if (opts?.brand)
                params.set('brand', opts.brand);
            return request('GET', `/catalog/search?${params.toString()}`);
        },
        searchGlobal: (opts) => {
            const params = new URLSearchParams();
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.mode)
                params.set('mode', opts.mode);
            if (opts?.category)
                params.set('category', opts.category);
            if (opts?.brand)
                params.set('brand', opts.brand);
            if (opts?.inStock)
                params.set('inStock', 'true');
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.minPricePaisa !== undefined) {
                params.set('minPricePaisa', String(opts.minPricePaisa));
            }
            if (opts?.maxPricePaisa !== undefined) {
                params.set('maxPricePaisa', String(opts.maxPricePaisa));
            }
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/catalog/search/global${q}`);
        },
        getCart: (opts) => {
            const params = new URLSearchParams();
            if (opts?.includeMeta)
                params.set('includeMeta', 'true');
            if (opts?.includeStock)
                params.set('includeStock', 'true');
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/cart${q}`);
        },
        getDeliveryPin: () => request('GET', '/cart/pin'),
        setDeliveryPin: (input) => request('PUT', '/cart/pin', input),
        clearDeliveryPin: () => request('DELETE', '/cart/pin'),
        listDeliveryPins: (opts) => {
            const params = new URLSearchParams();
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.citySlug)
                params.set('citySlug', opts.citySlug);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.labelPrefix)
                params.set('labelPrefix', opts.labelPrefix);
            if (opts?.hasLabel !== undefined)
                params.set('hasLabel', String(opts.hasLabel));
            if (opts?.citySlugPrefix)
                params.set('citySlugPrefix', opts.citySlugPrefix);
            if (opts?.labelSuffix)
                params.set('labelSuffix', opts.labelSuffix);
            if (opts?.citySlugSuffix)
                params.set('citySlugSuffix', opts.citySlugSuffix);
            if (opts?.hasCitySlug !== undefined) {
                params.set('hasCitySlug', String(opts.hasCitySlug));
                if (opts?.excludeCitySlug)
                    params.set('excludeCitySlug', opts.excludeCitySlug);
                if (opts?.excludeCitySlugPrefix)
                    params.set('excludeCitySlugPrefix', opts.excludeCitySlugPrefix);
                if (opts?.excludeCitySlugSuffix)
                    params.set('excludeCitySlugSuffix', opts.excludeCitySlugSuffix);
                if (opts?.excludeLabelPrefix)
                    params.set('excludeLabelPrefix', opts.excludeLabelPrefix);
                if (opts?.excludeLabelSuffix)
                    params.set('excludeLabelSuffix', opts.excludeLabelSuffix);
                if (opts?.excludeLabelContains)
                    params.set('excludeLabelContains', opts.excludeLabelContains);
                if (opts?.labelContains)
                    params.set('labelContains', opts.labelContains);
                if (opts?.citySlugContains)
                    params.set('citySlugContains', opts.citySlugContains);
                if (opts?.excludeCitySlugContains)
                    params.set('excludeCitySlugContains', opts.excludeCitySlugContains);
            }
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/cart/pins${q}`);
        },
        addDeliveryPin: (input) => request('POST', '/cart/pins', input),
        removeDeliveryPin: (addressId) => request('DELETE', `/cart/pins/${addressId}`),
        clearDeliveryPins: () => request('DELETE', '/cart/pins'),
        updateDeliveryPin: (addressId, input) => request('PATCH', `/cart/pins/${addressId}`, input),
        useDeliveryPin: (addressId) => request('POST', `/cart/pins/${addressId}/use`),
        checkCartStock: (opts) => {
            const params = new URLSearchParams();
            if (opts?.shortOnly)
                params.set('shortOnly', 'true');
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/cart/stock-check${q}`);
        },
        trimCartStock: () => request('POST', '/cart/trim-stock'),
        replaceCart: (storeId, items) => request('PUT', '/cart', { storeId, items }),
        addCartItem: (storeId, productId, quantity = 1) => request('POST', '/cart/items', { storeId, productId, quantity }),
        setCartItemQuantity: (productId, quantity) => request('PATCH', `/cart/items/${productId}`, { quantity }),
        setCartItemQuantities: (items) => request('PATCH', '/cart/items', { items }),
        removeCartItem: (productId) => request('DELETE', `/cart/items/${productId}`),
        clearCart: () => request('DELETE', '/cart'),
        applyPromo: (code) => request('POST', '/cart/apply-promo', { code }),
        listFavorites: (opts) => {
            const params = new URLSearchParams();
            if (opts?.storeId)
                params.set('storeId', opts.storeId);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.productIdPrefix)
                params.set('productIdPrefix', opts.productIdPrefix);
            if (opts?.productId)
                params.set('productId', opts.productId);
            if (opts?.productIdSuffix)
                params.set('productIdSuffix', opts.productIdSuffix);
            if (opts?.excludeProductId)
                params.set('excludeProductId', opts.excludeProductId);
            if (opts?.excludeStoreId)
                params.set('excludeStoreId', opts.excludeStoreId);
            if (opts?.excludeStoreIdPrefix)
                params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
            if (opts?.excludeStoreIdSuffix)
                params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
            if (opts?.excludeStoreIdContains)
                params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
            if (opts?.excludeProductIdContains)
                params.set('excludeProductIdContains', opts.excludeProductIdContains);
            if (opts?.productIdContains)
                params.set('productIdContains', opts.productIdContains);
            if (opts?.storeIdContains)
                params.set('storeIdContains', opts.storeIdContains);
            if (opts?.excludeProductIdPrefix)
                params.set('excludeProductIdPrefix', opts.excludeProductIdPrefix);
            if (opts?.excludeProductIdSuffix)
                params.set('excludeProductIdSuffix', opts.excludeProductIdSuffix);
            if (opts?.storeIdPrefix)
                params.set('storeIdPrefix', opts.storeIdPrefix);
            if (opts?.storeIdSuffix)
                params.set('storeIdSuffix', opts.storeIdSuffix);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/favorites${q}`);
        },
        addFavorite: (storeId, productId) => request('POST', '/favorites', { storeId, productId }),
        removeFavorite: (productId) => request('DELETE', `/favorites/${productId}`),
        clearFavorites: () => request('DELETE', '/favorites'),
        favoritesToCart: (productIdOrOpts) => {
            const opts = typeof productIdOrOpts === 'string'
                ? { productId: productIdOrOpts }
                : (productIdOrOpts ?? {});
            const body = {};
            if (opts.productId)
                body.productId = opts.productId;
            if (opts.clear)
                body.clear = true;
            if (opts.storeId)
                body.storeId = opts.storeId;
            if (opts.quantity !== undefined)
                body.quantity = opts.quantity;
            return request('POST', '/favorites/to-cart', Object.keys(body).length ? body : {});
        },
        checkoutCart: (opts) => {
            const body = {};
            if (opts?.citySlug)
                body.citySlug = opts.citySlug;
            if (opts?.lat !== undefined)
                body.lat = opts.lat;
            if (opts?.lng !== undefined)
                body.lng = opts.lng;
            if (opts?.tipPaisa !== undefined)
                body.tipPaisa = opts.tipPaisa;
            if (opts?.promoCode)
                body.promoCode = opts.promoCode;
            if (opts?.deliveryNote)
                body.deliveryNote = opts.deliveryNote;
            if (opts?.deliveryNoteCode)
                body.deliveryNoteCode = opts.deliveryNoteCode;
            if (opts?.trimStock)
                body.trimStock = true;
            if (opts?.paymentMethod)
                body.paymentMethod = opts.paymentMethod;
            return request('POST', '/cart/checkout', Object.keys(body).length ? body : {});
        },
        listPromos: (opts) => {
            const params = new URLSearchParams();
            if (opts?.includeDisabled)
                params.set('includeDisabled', 'true');
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.kind)
                params.set('kind', opts.kind);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.minDiscountPaisa !== undefined) {
                params.set('minDiscountPaisa', String(opts.minDiscountPaisa));
            }
            if (opts?.maxDiscountPaisa !== undefined) {
                params.set('maxDiscountPaisa', String(opts.maxDiscountPaisa));
            }
            if (opts?.minDiscountPercent !== undefined) {
                params.set('minDiscountPercent', String(opts.minDiscountPercent));
            }
            if (opts?.codePrefix)
                params.set('codePrefix', opts.codePrefix);
            if (opts?.maxDiscountPercent !== undefined) {
                params.set('maxDiscountPercent', String(opts.maxDiscountPercent));
            }
            if (opts?.codeSuffix)
                params.set('codeSuffix', opts.codeSuffix);
            if (opts?.hasPercentDiscount !== undefined) {
                params.set('hasPercentDiscount', String(opts.hasPercentDiscount));
            }
            if (opts?.hasFixedDiscount !== undefined) {
                params.set('hasFixedDiscount', String(opts.hasFixedDiscount));
            }
            if (opts?.excludeKind)
                params.set('excludeKind', opts.excludeKind);
            if (opts?.kindPrefix)
                params.set('kindPrefix', opts.kindPrefix);
            if (opts?.excludeKindPrefix)
                params.set('excludeKindPrefix', opts.excludeKindPrefix);
            if (opts?.excludeKindSuffix)
                params.set('excludeKindSuffix', opts.excludeKindSuffix);
            if (opts?.excludeCodeContains)
                params.set('excludeCodeContains', opts.excludeCodeContains);
            if (opts?.codeContains)
                params.set('codeContains', opts.codeContains);
            if (opts?.kindContains)
                params.set('kindContains', opts.kindContains);
            if (opts?.descriptionContains)
                params.set('descriptionContains', opts.descriptionContains);
            if (opts?.description)
                params.set('description', opts.description);
            if (opts?.excludeCodePrefix)
                params.set('excludeCodePrefix', opts.excludeCodePrefix);
            if (opts?.excludeCodeSuffix)
                params.set('excludeCodeSuffix', opts.excludeCodeSuffix);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request(`GET`, `/config/promos${q}`);
        },
        getPromo: (code) => request('GET', `/config/promos/${encodeURIComponent(code)}`),
        updatePromo: (code, patch) => request('PATCH', `/config/promos/${encodeURIComponent(code)}`, patch),
        reorderCart: (orderId) => request('POST', '/cart/reorder', orderId ? { orderId } : {}),
        reorderBest: () => request('POST', '/cart/reorder-ai', {}),
        listSessions: () => request('GET', '/auth/sessions'),
        revokeSession: (sessionId) => request('DELETE', `/auth/sessions/${encodeURIComponent(sessionId)}`),
        listCredentials: () => request('GET', '/auth/passkey/credentials'),
        deleteCredential: (credentialId) => request('DELETE', `/auth/passkey/credentials/${encodeURIComponent(credentialId)}`),
        loginHistory: () => request('GET', '/auth/history'),
        gourmetSection: () => request('GET', '/gourmet/section'),
        assistantPlan: (query, budgetPaisa, vegOnly, prior, storeId) => request('POST', '/assistant/plan', {
            query,
            budgetPaisa,
            vegOnly,
            priorQuery: prior?.query,
            priorLines: prior?.lines,
            storeId,
        }),
        claimInvite: (code) => request('POST', '/subscriptions/claim', { code }),
        getMembership: () => request('GET', '/subscriptions/me'),
        getCoins: () => request('GET', '/subscriptions/coins'),
        listSupplyOrders: () => request('GET', '/supplier/orders'),
        transitionSupplyOrder: (id, to) => request('POST', `/supplier/orders/${encodeURIComponent(id)}/transition`, { to }),
        listSupplierStatements: () => request('GET', '/supplier/statements'),
        listReplenishments: (opts) => {
            const params = new URLSearchParams();
            if (opts?.storeId)
                params.set('storeId', opts.storeId);
            if (opts?.status)
                params.set('status', opts.status);
            const qs = params.toString();
            return request('GET', `/supplier/replenishments${qs ? `?${qs}` : ''}`);
        },
        createReplenishment: (input) => request('POST', '/supplier/replenishments', input),
        receiveReplenishment: (input) => request('POST', '/supplier/receipts', input),
        drStatus: () => request('GET', '/dr/status'),
        drTick: () => request('POST', '/dr/tick'),
        issueInvite: (code, maxUses) => request('POST', '/subscriptions/invites', { code, maxUses }),
        curateProduct: (productId, rank, badge, pricePaisa) => request('POST', '/gourmet/curate', { productId, rank, badge, pricePaisa }),
        runExperiment: (metric, baseline, variant, mdePct) => request('POST', '/experiments/run', { metric, baseline, variant, mdePct }),
        listPharmacies: () => request('GET', '/pharmacy/pharmacies'),
        listPharmacyItems: (pharmacyId) => request('GET', `/pharmacy/pharmacies/${encodeURIComponent(pharmacyId)}/items`),
        submitPrescription: (issuedBy, expiresAt, coversItemIds) => request('POST', '/pharmacy/prescriptions', { issuedBy, expiresAt, coversItemIds }),
        listAllPrescriptions: () => request('GET', '/pharmacy/prescriptions'),
        reviewPrescription: (id, status) => request('POST', `/pharmacy/prescriptions/${encodeURIComponent(id)}/review`, { status }),
        createPharmacyOrder: (pharmacyId, items) => request('POST', '/pharmacy/orders', { pharmacyId, items }),
        listCities: (opts) => {
            const params = new URLSearchParams();
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.maxSlaMinutes !== undefined) {
                params.set('maxSlaMinutes', String(opts.maxSlaMinutes));
            }
            if (opts?.minSlaMinutes !== undefined) {
                params.set('minSlaMinutes', String(opts.minSlaMinutes));
            }
            if (opts?.minRadiusKm !== undefined) {
                params.set('minRadiusKm', String(opts.minRadiusKm));
            }
            if (opts?.maxRadiusKm !== undefined) {
                params.set('maxRadiusKm', String(opts.maxRadiusKm));
            }
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.hasDefaultStore !== undefined) {
                params.set('hasDefaultStore', String(opts.hasDefaultStore));
            }
            if (opts?.maxDeliveryFeePaisa !== undefined) {
                params.set('maxDeliveryFeePaisa', String(opts.maxDeliveryFeePaisa));
            }
            if (opts?.minDeliveryFeePaisa !== undefined) {
                params.set('minDeliveryFeePaisa', String(opts.minDeliveryFeePaisa));
            }
            if (opts?.maxFreeDeliveryAbovePaisa !== undefined) {
                params.set('maxFreeDeliveryAbovePaisa', String(opts.maxFreeDeliveryAbovePaisa));
            }
            if (opts?.minFreeDeliveryAbovePaisa !== undefined) {
                params.set('minFreeDeliveryAbovePaisa', String(opts.minFreeDeliveryAbovePaisa));
            }
            if (opts?.slugPrefix)
                params.set('slugPrefix', opts.slugPrefix);
            if (opts?.namePrefix)
                params.set('namePrefix', opts.namePrefix);
            if (opts?.slugSuffix)
                params.set('slugSuffix', opts.slugSuffix);
            if (opts?.nameSuffix)
                params.set('nameSuffix', opts.nameSuffix);
            if (opts?.hasFreeDelivery !== undefined) {
                params.set('hasFreeDelivery', String(opts.hasFreeDelivery));
            }
            if (opts?.timezone)
                params.set('timezone', opts.timezone);
            if (opts?.currency)
                params.set('currency', opts.currency);
            if (opts?.excludeTimezone)
                params.set('excludeTimezone', opts.excludeTimezone);
            if (opts?.excludeCurrency)
                params.set('excludeCurrency', opts.excludeCurrency);
            if (opts?.excludeSlugPrefix)
                params.set('excludeSlugPrefix', opts.excludeSlugPrefix);
            if (opts?.excludeSlug)
                params.set('excludeSlug', opts.excludeSlug);
            if (opts?.excludeSlugSuffix)
                params.set('excludeSlugSuffix', opts.excludeSlugSuffix);
            if (opts?.excludeTimezonePrefix)
                params.set('excludeTimezonePrefix', opts.excludeTimezonePrefix);
            if (opts?.excludeNamePrefix)
                params.set('excludeNamePrefix', opts.excludeNamePrefix);
            if (opts?.excludeNameSuffix)
                params.set('excludeNameSuffix', opts.excludeNameSuffix);
            if (opts?.excludeSlugContains)
                params.set('excludeSlugContains', opts.excludeSlugContains);
            if (opts?.excludeTimezoneSuffix)
                params.set('excludeTimezoneSuffix', opts.excludeTimezoneSuffix);
            if (opts?.excludeNameContains)
                params.set('excludeNameContains', opts.excludeNameContains);
            if (opts?.excludeCurrencyPrefix)
                params.set('excludeCurrencyPrefix', opts.excludeCurrencyPrefix);
            if (opts?.slugContains)
                params.set('slugContains', opts.slugContains);
            if (opts?.nameContains)
                params.set('nameContains', opts.nameContains);
            if (opts?.currencyContains)
                params.set('currencyContains', opts.currencyContains);
            if (opts?.timezoneContains)
                params.set('timezoneContains', opts.timezoneContains);
            if (opts?.excludeCurrencySuffix)
                params.set('excludeCurrencySuffix', opts.excludeCurrencySuffix);
            if (opts?.excludeTimezoneContains)
                params.set('excludeTimezoneContains', opts.excludeTimezoneContains);
            if (opts?.timezonePrefix)
                params.set('timezonePrefix', opts.timezonePrefix);
            if (opts?.timezoneSuffix)
                params.set('timezoneSuffix', opts.timezoneSuffix);
            if (opts?.currencyPrefix)
                params.set('currencyPrefix', opts.currencyPrefix);
            if (opts?.currencySuffix)
                params.set('currencySuffix', opts.currencySuffix);
            if (opts?.name)
                params.set('name', opts.name);
            if (opts?.exactSlaMinutes !== undefined) {
                params.set('exactSlaMinutes', String(opts.exactSlaMinutes));
            }
            if (opts?.exactRadiusKm !== undefined) {
                params.set('exactRadiusKm', String(opts.exactRadiusKm));
            }
            if (opts?.exactDeliveryFeePaisa !== undefined) {
                params.set('exactDeliveryFeePaisa', String(opts.exactDeliveryFeePaisa));
            }
            if (opts?.slug)
                params.set('slug', opts.slug);
            if (opts?.excludeName)
                params.set('excludeName', opts.excludeName);
            if (opts?.exactFreeDeliveryAbovePaisa !== undefined) {
                params.set('exactFreeDeliveryAbovePaisa', String(opts.exactFreeDeliveryAbovePaisa));
            }
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/config/cities${q}`);
        },
        getCity: (slug) => request('GET', `/config/cities/${encodeURIComponent(slug)}`),
        updateCity: (slug, patch) => request('PATCH', `/config/cities/${encodeURIComponent(slug)}`, patch),
        checkServiceability: (opts) => {
            const q = new URLSearchParams({
                lat: String(opts.lat),
                lng: String(opts.lng),
            });
            if (opts.citySlug)
                q.set('citySlug', opts.citySlug);
            if (opts.storeId)
                q.set('storeId', opts.storeId);
            return request('GET', `/config/serviceability?${q}`);
        },
        listFlags: (opts) => {
            const params = new URLSearchParams();
            if (opts?.enabled !== undefined)
                params.set('enabled', String(opts.enabled));
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.killSwitch !== undefined) {
                params.set('killSwitch', String(opts.killSwitch));
            }
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.keyPrefix)
                params.set('keyPrefix', opts.keyPrefix);
            if (opts?.keySuffix)
                params.set('keySuffix', opts.keySuffix);
            if (opts?.descriptionPrefix)
                params.set('descriptionPrefix', opts.descriptionPrefix);
            if (opts?.descriptionSuffix)
                params.set('descriptionSuffix', opts.descriptionSuffix);
            if (opts?.key)
                params.set('key', opts.key);
            if (opts?.excludeKey)
                params.set('excludeKey', opts.excludeKey);
            if (opts?.excludeKeyPrefix)
                params.set('excludeKeyPrefix', opts.excludeKeyPrefix);
            if (opts?.excludeKeySuffix)
                params.set('excludeKeySuffix', opts.excludeKeySuffix);
            if (opts?.excludeKeyContains)
                params.set('excludeKeyContains', opts.excludeKeyContains);
            if (opts?.excludeDescriptionContains)
                params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
            if (opts?.excludeDescriptionPrefix)
                params.set('excludeDescriptionPrefix', opts.excludeDescriptionPrefix);
            if (opts?.excludeDescriptionSuffix)
                params.set('excludeDescriptionSuffix', opts.excludeDescriptionSuffix);
            if (opts?.keyContains)
                params.set('keyContains', opts.keyContains);
            if (opts?.descriptionContains)
                params.set('descriptionContains', opts.descriptionContains);
            if (opts?.description)
                params.set('description', opts.description);
            if (opts?.excludeDescription)
                params.set('excludeDescription', opts.excludeDescription);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/config/flags${q}`);
        },
        getFlag: (key) => request('GET', `/config/flags/${encodeURIComponent(key)}`),
        updateFlag: (key, patch) => request('PATCH', `/config/flags/${encodeURIComponent(key)}`, patch),
        listNotifications: (opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.unreadOnly)
                params.set('unreadOnly', 'true');
            if (opts?.type)
                params.set('type', opts.type);
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.since)
                params.set('since', opts.since);
            if (opts?.until)
                params.set('until', opts.until);
            if (opts?.typePrefix)
                params.set('typePrefix', opts.typePrefix);
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.q)
                params.set('q', opts.q);
            if (opts?.readOnly)
                params.set('readOnly', 'true');
            if (opts?.typeSuffix)
                params.set('typeSuffix', opts.typeSuffix);
            if (opts?.titlePrefix)
                params.set('titlePrefix', opts.titlePrefix);
            if (opts?.bodyPrefix)
                params.set('bodyPrefix', opts.bodyPrefix);
            if (opts?.titleSuffix)
                params.set('titleSuffix', opts.titleSuffix);
            if (opts?.bodySuffix)
                params.set('bodySuffix', opts.bodySuffix);
            if (opts?.excludeType)
                params.set('excludeType', opts.excludeType);
            if (opts?.excludeTypePrefix)
                params.set('excludeTypePrefix', opts.excludeTypePrefix);
            if (opts?.excludeTypeSuffix)
                params.set('excludeTypeSuffix', opts.excludeTypeSuffix);
            if (opts?.excludeTitlePrefix)
                params.set('excludeTitlePrefix', opts.excludeTitlePrefix);
            if (opts?.excludeTitleSuffix)
                params.set('excludeTitleSuffix', opts.excludeTitleSuffix);
            if (opts?.excludeBodyPrefix)
                params.set('excludeBodyPrefix', opts.excludeBodyPrefix);
            if (opts?.excludeBodySuffix)
                params.set('excludeBodySuffix', opts.excludeBodySuffix);
            if (opts?.excludeTypeContains)
                params.set('excludeTypeContains', opts.excludeTypeContains);
            if (opts?.excludeTitleContains)
                params.set('excludeTitleContains', opts.excludeTitleContains);
            if (opts?.excludeBodyContains)
                params.set('excludeBodyContains', opts.excludeBodyContains);
            if (opts?.typeContains)
                params.set('typeContains', opts.typeContains);
            if (opts?.titleContains)
                params.set('titleContains', opts.titleContains);
            if (opts?.bodyContains)
                params.set('bodyContains', opts.bodyContains);
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.excludeStatus)
                params.set('excludeStatus', opts.excludeStatus);
            if (opts?.statusContains)
                params.set('statusContains', opts.statusContains);
            if (opts?.excludeStatusContains)
                params.set('excludeStatusContains', opts.excludeStatusContains);
            if (opts?.title)
                params.set('title', opts.title);
            if (opts?.body)
                params.set('body', opts.body);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/notifications${q}`);
        },
        getNotification: (id) => request('GET', `/notifications/${id}`),
        markNotificationRead: (id) => request('PATCH', `/notifications/${id}/read`),
        markNotificationUnread: (id) => request('PATCH', `/notifications/${id}/unread`),
        deleteNotification: (id) => request('DELETE', `/notifications/${id}`),
        getNotificationUnreadCount: (opts) => {
            const params = new URLSearchParams();
            if (opts?.type)
                params.set('type', opts.type);
            if (opts?.typePrefix)
                params.set('typePrefix', opts.typePrefix);
            if (opts?.since)
                params.set('since', opts.since);
            if (opts?.until)
                params.set('until', opts.until);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/notifications/unread-count${q}`);
        },
        markAllNotificationsRead: () => request('POST', '/notifications/read-all'),
        clearAllNotifications: () => request('DELETE', '/notifications'),
        getNotificationPreferences: () => request('GET', '/notifications/preferences'),
        updateNotificationPreferences: (prefs) => request('PUT', '/notifications/preferences', prefs),
        registerDeviceToken: (token, platform) => request('PUT', '/notifications/devices', { token, platform }),
        listDispatchQueue: (opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.minTotalPaisa !== undefined) {
                params.set('minTotalPaisa', String(opts.minTotalPaisa));
            }
            if (opts?.maxTotalPaisa !== undefined) {
                params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
            }
            if (opts?.storeIdPrefix)
                params.set('storeIdPrefix', opts.storeIdPrefix);
            if (opts?.statusSuffix)
                params.set('statusSuffix', opts.statusSuffix);
            if (opts?.storeIdSuffix)
                params.set('storeIdSuffix', opts.storeIdSuffix);
            if (opts?.statusPrefix)
                params.set('statusPrefix', opts.statusPrefix);
            if (opts?.buyerIdPrefix)
                params.set('buyerIdPrefix', opts.buyerIdPrefix);
            if (opts?.buyerIdSuffix)
                params.set('buyerIdSuffix', opts.buyerIdSuffix);
            if (opts?.excludeBuyerIdPrefix)
                params.set('excludeBuyerIdPrefix', opts.excludeBuyerIdPrefix);
            if (opts?.excludeBuyerIdSuffix)
                params.set('excludeBuyerIdSuffix', opts.excludeBuyerIdSuffix);
            if (opts?.excludeStoreIdPrefix)
                params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
            if (opts?.excludeStoreIdSuffix)
                params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
            if (opts?.excludeStoreIdContains)
                params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
            if (opts?.excludeBuyerIdContains)
                params.set('excludeBuyerIdContains', opts.excludeBuyerIdContains);
            if (opts?.excludeStatusContains)
                params.set('excludeStatusContains', opts.excludeStatusContains);
            if (opts?.buyerIdContains)
                params.set('buyerIdContains', opts.buyerIdContains);
            if (opts?.storeIdContains)
                params.set('storeIdContains', opts.storeIdContains);
            if (opts?.statusContains)
                params.set('statusContains', opts.statusContains);
            if (opts?.excludeStoreId)
                params.set('excludeStoreId', opts.excludeStoreId);
            if (opts?.excludeStatusPrefix)
                params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
            if (opts?.excludeStatusSuffix)
                params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
            if (opts?.excludeStatus)
                params.set('excludeStatus', opts.excludeStatus);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/dispatch/queue${q}`);
        },
        listMyDispatchAssignments: (riderId, opts) => {
            const params = new URLSearchParams();
            if (riderId)
                params.set('riderId', riderId);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.storeId)
                params.set('storeId', opts.storeId);
            if (opts?.minTotalPaisa !== undefined) {
                params.set('minTotalPaisa', String(opts.minTotalPaisa));
            }
            if (opts?.maxTotalPaisa !== undefined) {
                params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
            }
            if (opts?.statusPrefix)
                params.set('statusPrefix', opts.statusPrefix);
            if (opts?.statusSuffix)
                params.set('statusSuffix', opts.statusSuffix);
            if (opts?.excludeStatus)
                params.set('excludeStatus', opts.excludeStatus);
            if (opts?.excludeStatusPrefix)
                params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
            if (opts?.storeIdPrefix)
                params.set('storeIdPrefix', opts.storeIdPrefix);
            if (opts?.excludeStoreIdPrefix)
                params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
            if (opts?.excludeStoreIdSuffix)
                params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
            if (opts?.excludeStoreIdContains)
                params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
            if (opts?.storeIdContains)
                params.set('storeIdContains', opts.storeIdContains);
            if (opts?.statusContains)
                params.set('statusContains', opts.statusContains);
            if (opts?.excludeStatusContains)
                params.set('excludeStatusContains', opts.excludeStatusContains);
            if (opts?.excludeBuyerId)
                params.set('excludeBuyerId', opts.excludeBuyerId);
            if (opts?.buyerIdPrefix)
                params.set('buyerIdPrefix', opts.buyerIdPrefix);
            if (opts?.buyerIdSuffix)
                params.set('buyerIdSuffix', opts.buyerIdSuffix);
            if (opts?.buyerIdContains)
                params.set('buyerIdContains', opts.buyerIdContains);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/dispatch/my-assignments${q}`);
        },
        listDispatchLoads: (opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.minActive !== undefined)
                params.set('minActive', String(opts.minActive));
            if (opts?.maxActive !== undefined)
                params.set('maxActive', String(opts.maxActive));
            if (opts?.withGps)
                params.set('withGps', 'true');
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.maxDistanceKm !== undefined) {
                params.set('maxDistanceKm', String(opts.maxDistanceKm));
            }
            if (opts?.minDistanceKm !== undefined) {
                params.set('minDistanceKm', String(opts.minDistanceKm));
            }
            if (opts?.riderIdPrefix)
                params.set('riderIdPrefix', opts.riderIdPrefix);
            if (opts?.riderIdSuffix)
                params.set('riderIdSuffix', opts.riderIdSuffix);
            if (opts?.riderId)
                params.set('riderId', opts.riderId);
            if (opts?.excludeRiderIdPrefix)
                params.set('excludeRiderIdPrefix', opts.excludeRiderIdPrefix);
            if (opts?.excludeRiderIdSuffix)
                params.set('excludeRiderIdSuffix', opts.excludeRiderIdSuffix);
            if (opts?.zeroActive)
                params.set('zeroActive', 'true');
            if (opts?.hasActive)
                params.set('hasActive', 'true');
            if (opts?.withDistance)
                params.set('withDistance', 'true');
            if (opts?.withoutDistance)
                params.set('withoutDistance', 'true');
            if (opts?.zeroDistance)
                params.set('zeroDistance', 'true');
            if (opts?.exactActive !== undefined)
                params.set('exactActive', String(opts.exactActive));
            if (opts?.exactDistanceKm !== undefined)
                params.set('exactDistanceKm', String(opts.exactDistanceKm));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/dispatch/loads${q}`);
        },
        getOpsMetrics: () => request('GET', '/ops/metrics'),
        getOpsAlerts: () => request('GET', '/ops/alerts'),
        updateDispatchLocation: (lat, lng, vehicleType) => request('POST', '/dispatch/location', { lat, lng, ...(vehicleType !== undefined ? { vehicleType } : {}) }),
        getDispatchLocation: (riderId) => request('GET', `/dispatch/location/${riderId}`),
        listDispatchLocations: (opts) => {
            const params = new URLSearchParams();
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            if (opts?.withGps)
                params.set('withGps', 'true');
            if (opts?.withoutGps)
                params.set('withoutGps', 'true');
            if (opts?.offset !== undefined)
                params.set('offset', String(opts.offset));
            if (opts?.sort)
                params.set('sort', opts.sort);
            if (opts?.riderIdPrefix)
                params.set('riderIdPrefix', opts.riderIdPrefix);
            if (opts?.riderId)
                params.set('riderId', opts.riderId);
            if (opts?.riderIdSuffix)
                params.set('riderIdSuffix', opts.riderIdSuffix);
            if (opts?.excludeRiderId)
                params.set('excludeRiderId', opts.excludeRiderId);
            if (opts?.excludeRiderIdSuffix)
                params.set('excludeRiderIdSuffix', opts.excludeRiderIdSuffix);
            if (opts?.excludeRiderIdContains)
                params.set('excludeRiderIdContains', opts.excludeRiderIdContains);
            if (opts?.riderIdContains)
                params.set('riderIdContains', opts.riderIdContains);
            if (opts?.hasUpdatedAt)
                params.set('hasUpdatedAt', 'true');
            if (opts?.withoutUpdatedAt)
                params.set('withoutUpdatedAt', 'true');
            if (opts?.updatedSince)
                params.set('updatedSince', opts.updatedSince);
            if (opts?.updatedUntil)
                params.set('updatedUntil', opts.updatedUntil);
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/dispatch/locations${q}`);
        },
        getDispatchAssignment: (orderId) => request('GET', `/dispatch/assignments/${orderId}`),
        assignDispatch: (orderId, riderId) => request('POST', '/dispatch/assign', {
            orderId,
            ...(riderId ? { riderId } : {}),
        }),
        autoAssignDispatch: (riderId) => request('POST', '/dispatch/auto-assign', riderId ? { riderId } : {}),
        createDispatchOffers: (orderId, riderId) => request('POST', '/dispatch/offers', riderId ? { orderId, riderId } : { orderId }),
        listMyDispatchOffers: () => request('GET', '/dispatch/my-offers'),
        acceptDispatchOffer: (orderId) => request('POST', `/dispatch/offers/${orderId}/accept`, {}),
        declineDispatchOffer: (orderId) => request('POST', `/dispatch/offers/${orderId}/decline`, {}),
        getWelfareSummary: (state, quarter) => request('GET', `/compliance/welfare/${state}/${quarter}`),
        getMyWelfare: () => request('GET', '/compliance/welfare/me'),
        listMyDispatchHistory: (opts) => {
            const q = opts?.limit !== undefined ? `?limit=${opts.limit}` : '';
            return request('GET', `/dispatch/my-history${q}`);
        },
        getRiderAvailability: () => request('GET', '/dispatch/availability'),
        setRiderAvailability: (online) => request('POST', '/dispatch/availability', { online }),
        getMyEarnings: () => request('GET', '/payouts/earnings/me'),
        requestDeliveryOtp: (orderId) => request('POST', `/orders/${orderId}/delivery-proof/otp`, {}),
        submitDeliveryProof: (orderId, input) => request('POST', `/orders/${orderId}/delivery-proof`, input),
        getDeliveryProof: (orderId) => request('GET', `/orders/${orderId}/delivery-proof`),
        getOrderCod: (orderId) => request('GET', `/orders/${orderId}/cod`),
        collectOrderCod: (orderId, amountPaisa, method) => request('POST', `/orders/${orderId}/cod/collect`, {
            amountPaisa,
            ...(method ? { method } : {}),
        }),
        failOrderCod: (orderId) => request('POST', `/orders/${orderId}/cod/fail`, {}),
        markWelfareFilingDeposited: (state, quarter, body) => request('POST', `/compliance/welfare/${state}/${quarter}/filing`, body),
        listWelfareAccruals: (opts) => {
            const params = new URLSearchParams();
            if (opts?.riderId)
                params.set('riderId', opts.riderId);
            if (opts?.state)
                params.set('state', opts.state);
            if (opts?.quarter)
                params.set('quarter', opts.quarter);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/compliance/accruals${q}`);
        },
        createReturnRequest: (body) => request('POST', '/returns', body),
        listReturnRequests: (opts) => {
            const params = new URLSearchParams();
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/returns${q}`);
        },
        getReturnRequest: (id) => request('GET', `/returns/${id}`),
        cancelReturnRequest: (id) => request('POST', `/returns/${id}/cancel`),
        inspectReturnRequest: (id, body) => request('POST', `/returns/${id}/inspect`, body),
        resolveReturnRequest: (id, body) => request('POST', `/returns/${id}/resolve`, body),
        createSupportCase: (body) => request('POST', '/support', body),
        listSupportCases: (opts) => {
            const params = new URLSearchParams();
            if (opts?.status)
                params.set('status', opts.status);
            if (opts?.limit !== undefined)
                params.set('limit', String(opts.limit));
            const q = params.toString() ? `?${params.toString()}` : '';
            return request('GET', `/support${q}`);
        },
        getSupportCase: (id) => request('GET', `/support/${id}`),
        replySupportCase: (id, body) => request('POST', `/support/${id}/replies`, body),
        updateSupportCase: (id, body) => request('PATCH', `/support/${id}`, body),
    };
}
//# sourceMappingURL=index.js.map