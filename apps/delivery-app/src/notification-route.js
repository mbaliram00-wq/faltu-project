export function routeNotification(n) {
    const raw = n.data?.['orderId'];
    const orderId = typeof raw === 'string' ? raw : undefined;
    const type = (n.type ?? '').toUpperCase();
    const event = (n.event ?? '').toLowerCase();
    if (event === 'dispatch.assigned' || type === 'DISPATCH') {
        return orderId ? { screen: 'ActiveDelivery', orderId } : { screen: 'Offers' };
    }
    if (type.startsWith('PAYMENT') || type.startsWith('PAYOUT')) {
        return { screen: 'Earnings' };
    }
    if (type === 'ORDER' || type === 'CANCELLATION') {
        return orderId ? { screen: 'ActiveDelivery', orderId } : { screen: 'Home' };
    }
    return { screen: 'Inbox' };
}
//# sourceMappingURL=notification-route.js.map