/**
 * Notification / realtime-event deep links. Assignment notifications carry
 * `data.orderId` (monolith notifyRiderOnAssign) and must land on the active
 * delivery — not on Home.
 */
export type NotificationScreen = 'ActiveDelivery' | 'Offers' | 'Earnings' | 'Inbox' | 'Home';

export interface NotificationRoute {
  screen: NotificationScreen;
  orderId?: string;
}

export interface NotificationLike {
  type?: string;
  event?: string;
  data?: Record<string, unknown>;
}

export function routeNotification(n: NotificationLike): NotificationRoute {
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
