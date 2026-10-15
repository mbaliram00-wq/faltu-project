export function formatOrderForRider(order) {
    return {
        id: order.id,
        status: order.status,
        storeName: order.storeName ?? 'Store',
        storeAddress: order.storeAddress ?? '',
        customerName: order.customerName ?? 'Customer',
        customerAddress: order.customerAddress ?? '',
        items: (order.items ?? []).map((i) => ({
            name: i.name ?? 'Item',
            quantity: i.quantity,
            pricePaisa: i.unitPricePaisa ?? 0,
        })),
        totalPaisa: order.totalPaisa ?? 0,
        deliveryFeePaisa: order.deliveryFeePaisa ?? 0,
        tipPaisa: order.tipPaisa ?? 0,
        distanceKm: order.distanceKm ?? 0,
        etaMinutes: order.etaMinutes ?? 0,
    };
}
export function orderStatusText(status) {
    const map = {
        ASSIGNED: 'Pickup ready',
        PICKED_UP: 'Picked up',
        IN_TRANSIT: 'On the way',
        DELIVERED: 'Delivered',
        FAILED_DELIVERY: 'Failed',
        RETURNED: 'Returned',
    };
    return map[status] ?? status;
}
export function orderTotalDisplay(totalPaisa) {
    return `₹${(totalPaisa / 100).toFixed(0)}`;
}
//# sourceMappingURL=order-details.js.map