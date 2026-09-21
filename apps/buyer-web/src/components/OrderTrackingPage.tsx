import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../state/store';
import { PageContainer } from './ui/PageContainer';
import { EmptyState } from './ui/EmptyState';
import { statusLabel } from '../lib/labels';

const FOOD = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'];
const GROCERY = ['PAYMENT_CONFIRMED', 'PICKING', 'PACKED', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED'];

export function OrderTrackingPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const orders = useStore((s) => s.recentOrders ?? []);
  const timeline = useStore((s) => s.orderTimeline as { status?: string; etaMinutes?: number; events?: { toStatus?: string; at?: string }[] } | null);
  const track = useStore((s) => s.trackOrder);
  const reorder = useStore((s) => s.reorderOrder);
  const cancelOrder = useStore((s) => s.cancelOrder);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const repeatLabel = mode === 'grocery' ? 'Buy again' : 'Order again';
  const fmtPaisa = useStore((s) => s.fmtPaisa!);

  useEffect(() => {
    if (orderId) void track?.(orderId);
  }, [orderId, track]);

  const order = orders.find((o) => String(o.id) === orderId);
  const status = String(timeline?.status ?? order?.status ?? '');
  const steps = mode === 'grocery' ? GROCERY : FOOD;
  const idx = steps.indexOf(status);

  if (!order && !timeline) {
    return (
      <PageContainer narrow>
        <EmptyState title="Order not found" subtitle="Check your order history" action={<Link to="/orders">Orders</Link>} />
      </PageContainer>
    );
  }

  return (
    <PageContainer narrow>
      <main id="main">
        <p className="muted"><Link to="/orders">← Orders</Link></p>
        {timeline?.etaMinutes != null && (
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 .5rem' }}>ETA {timeline.etaMinutes} min</h1>
        )}
        <p style={{ fontWeight: 700 }}>{statusLabel(status)}</p>
        {order && <p className="muted">{fmtPaisa(order.totalPaisa ?? 0)} · {order.items?.length ?? 0} items</p>}
        <ol className="tracking-steps">
          {steps.map((s, i) => (
            <li key={s} className={i <= idx ? 'is-done' : undefined}>
              {statusLabel(s)}
            </li>
          ))}
        </ol>
        <div className="row" style={{ gap: '.5rem' }}>
          {['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(status) && (
            <button type="button" className="ghost danger" onClick={() => orderId && void cancelOrder?.(orderId)}>Cancel</button>
          )}
          <button type="button" className="ghost" onClick={() => void reorder?.(orderId)}>{repeatLabel}</button>
        </div>
      </main>
    </PageContainer>
  );
}
