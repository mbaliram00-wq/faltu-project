import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RETURN_REASON_CODES } from '@faltu/api-client';
import { useStore } from '../state/store';
import { PageContainer } from './ui/PageContainer';
import { EmptyState } from './ui/EmptyState';
import { statusLabel } from '../lib/labels';
import { friendlyError } from '../lib/errors';
import { canCancelOrder, canRequestReturn, isPostPickup } from '../lib/orderHelp';

const FOOD = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'];
const GROCERY = ['PAYMENT_CONFIRMED', 'PICKING', 'PACKED', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED'];

type PaymentInfo = { status?: string; amountPaisa?: number } | null | undefined;

export function OrderTrackingPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const orders = useStore((s) => s.recentOrders ?? []);
  const timeline = useStore((s) => s.orderTimeline as { status?: string; etaMinutes?: number; events?: { toStatus?: string; at?: string }[]; _payment?: PaymentInfo } | null);
  const track = useStore((s) => s.trackOrder);
  const reorder = useStore((s) => s.reorderOrder);
  const cancelOrder = useStore((s) => s.cancelOrder);
  const requestReturn = useStore((s) => s.requestReturn);
  const openSupportCase = useStore((s) => s.openSupportCase);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const repeatLabel = mode === 'grocery' ? 'Buy again' : 'Order again';
  const fmtPaisa = useStore((s) => s.fmtPaisa!);

  const [returnReason, setReturnReason] = useState<string>('QUALITY');
  const [returnBusy, setReturnBusy] = useState(false);
  const [caseBusy, setCaseBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  useEffect(() => {
    if (orderId) void track?.(orderId);
  }, [orderId, track]);

  const order = orders.find((o) => String(o.id) === orderId);
  const status = String(timeline?.status ?? order?.status ?? '');
  const steps = mode === 'grocery' ? GROCERY : FOOD;
  const idx = steps.indexOf(status);
  const payment = timeline?._payment ?? undefined;
  const windowMs = order?.returnWindowMsRemaining ?? 0;

  const handleCancel = async () => {
    if (!orderId) return;
    setNotice(null);
    try {
      await cancelOrder?.(orderId);
      setNotice({ text: 'Order cancelled' });
    } catch (e) {
      setNotice({ text: friendlyError(e), isError: true });
    }
  };

  const handleReturn = async () => {
    if (!orderId) return;
    setReturnBusy(true);
    setNotice(null);
    try {
      await requestReturn?.(orderId, returnReason);
      setNotice({ text: 'Return requested — track it under Returns' });
      await track?.(orderId);
    } catch (e) {
      setNotice({ text: friendlyError(e), isError: true });
    } finally {
      setReturnBusy(false);
    }
  };

  const handleOpenCase = async () => {
    if (!orderId) return;
    setCaseBusy(true);
    setNotice(null);
    try {
      await openSupportCase?.(orderId, `Help needed with order (status: ${statusLabel(status)})`);
      setNotice({ text: 'Support case opened — our team will reply shortly' });
    } catch (e) {
      setNotice({ text: friendlyError(e), isError: true });
    } finally {
      setCaseBusy(false);
    }
  };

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

        <section className="card" aria-labelledby="order-help-h" style={{ marginTop: '1rem' }}>
          <h2 id="order-help-h" style={{ fontSize: '1rem', margin: '0 0 .5rem' }}>Help with this order</h2>

          <p className="muted" style={{ margin: '.25rem 0' }}>
            Payment:{' '}
            {payment?.status ? (
              <span className="badge">{statusLabel(payment.status)}{payment.amountPaisa != null ? ` · ${fmtPaisa(payment.amountPaisa)}` : ''}</span>
            ) : (
              <span>No payment record for this order</span>
            )}
          </p>

          {isPostPickup(status) && (
            <p className="muted" style={{ margin: '.25rem 0' }}>
              On the way — you can’t cancel after pickup. Track the order above for live status.
            </p>
          )}

          {canRequestReturn(status, windowMs) && (
            <div className="row" style={{ gap: '.5rem', marginTop: '.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label htmlFor="return-reason" className="muted" style={{ fontSize: '.85rem' }}>Item problem</label>
              <select
                id="return-reason"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                style={{ minHeight: '2.25rem' }}
              >
                {RETURN_REASON_CODES.map((code) => (
                  <option key={code} value={code}>{code.replace(/_/g, ' ').toLowerCase()}</option>
                ))}
              </select>
              <button type="button" className="ghost" onClick={() => void handleReturn()} disabled={returnBusy} aria-busy={returnBusy}>
                {returnBusy ? 'Submitting…' : 'Request return'}
              </button>
            </div>
          )}

          <div className="row" style={{ gap: '.5rem', marginTop: '.5rem' }}>
            {canCancelOrder(status) && (
              <button type="button" className="ghost danger" onClick={() => void handleCancel()}>Cancel</button>
            )}
            <button type="button" className="ghost" onClick={() => void reorder?.(orderId)}>{repeatLabel}</button>
            <button type="button" className="ghost" onClick={() => void handleOpenCase()} disabled={caseBusy} aria-busy={caseBusy}>
              {caseBusy ? 'Opening…' : 'Open a case'}
            </button>
          </div>

          {notice && (
            <p role={notice.isError ? 'alert' : 'status'} style={{ margin: '.5rem 0 0', color: notice.isError ? 'var(--color-danger, #b91c1c)' : undefined }}>
              {notice.text}
            </p>
          )}
        </section>
      </main>
    </PageContainer>
  );
}
