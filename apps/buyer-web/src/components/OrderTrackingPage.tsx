import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RETURN_REASON_CODES } from '@faltu/api-client';
import { useStore } from '../state/store';
import { PageContainer } from './ui/PageContainer';
import { EmptyState } from './ui/EmptyState';
import { statusLabel } from '../lib/labels';
import { friendlyError } from '../lib/errors';
import { canCancelOrder, canRequestReturn, isPostPickup } from '../lib/orderHelp';
import { osmRiderMapUrl } from '../lib/maps';
import { useWebLocale } from './ui/LocaleProvider';

const FOOD = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'];
const GROCERY = ['PAYMENT_CONFIRMED', 'PICKING', 'PACKED', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED'];

type PaymentInfo = { status?: string; amountPaisa?: number } | null | undefined;
type TimelineView = {
  status?: string;
  etaMinutes?: number;
  etaMin?: number;
  etaMax?: number;
  liveEtaMin?: number | null;
  liveEtaMax?: number | null;
  etaBasis?: 'rider-position' | 'sla' | null;
  etaMode?: 'road' | 'straight-line' | null;
  etaDistanceKm?: number | null;
  etaLastFixAt?: string | null;
  riderFix?: { lat: number; lng: number; updatedAt: string } | null;
  events?: { toStatus?: string; at?: string }[];
  _payment?: PaymentInfo;
} | null;

/** "just now" / "2 min ago" — a position without a freshness is a rumour. */
function relTime(iso: string | null | undefined, label: (key: string) => string): string {
  if (!iso) return label('tracking.unknown');
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return label('tracking.unknown');
  const ageSec = Math.max(0, Math.round((Date.now() - parsed) / 1000));
  if (ageSec < 60) return label('tracking.secondsAgo').replace('{seconds}', String(ageSec));
  const min = Math.round(ageSec / 60);
  if (min < 60) return label('tracking.minutesAgo').replace('{minutes}', String(min));
  return label('tracking.hoursAgo').replace('{hours}', String(Math.round(min / 60)));
}

/** The live arrival window, when the server computed one from the rider's position. */
function liveEtaLabel(timeline: TimelineView, label: (key: string) => string): string | null {
  const min = timeline?.liveEtaMin;
  const max = timeline?.liveEtaMax;
  if (min == null || max == null) return null;
  return label('tracking.minutesUnit').replace('{minutes}', max > min ? `${min}–${max}` : String(min));
}

const RETURN_REASON_KEYS: Record<(typeof RETURN_REASON_CODES)[number], string> = {
  DAMAGED: 'returns.reason.damaged',
  WRONG_ITEM: 'returns.reason.wrongItem',
  EXPIRED: 'returns.reason.expired',
  UNDERWEIGHT: 'returns.reason.underweight',
  MISSING: 'returns.reason.missing',
  QUALITY: 'returns.reason.quality',
  OTHER: 'returns.reason.other',
};

/**
 * Where the arrival number came from. A number computed from the rider's
 * position and a status estimate must not read the same.
 */
function etaSourceLabel(timeline: TimelineView, label: (key: string) => string): string {
  if (timeline?.etaBasis !== 'rider-position') return label('tracking.etaEstimate');
  if (timeline.etaMode === 'road') return label('tracking.etaRoad');
  if (timeline.etaMode === 'straight-line') return label('tracking.etaStraightLine');
  return label('tracking.etaRider');
}

export function OrderTrackingPage() {
  const { t: label } = useWebLocale();
  const { orderId } = useParams<{ orderId: string }>();
  const orders = useStore((s) => s.recentOrders ?? []);
  const timeline = useStore((s) => s.orderTimeline as TimelineView);
  const track = useStore((s) => s.trackOrder);
  const reorder = useStore((s) => s.reorderOrder);
  const cancelOrder = useStore((s) => s.cancelOrder);
  const requestReturn = useStore((s) => s.requestReturn);
  const openSupportCase = useStore((s) => s.openSupportCase);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const repeatLabel = mode === 'grocery' ? label('orders.buyAgain') : label('orders.orderAgain');
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const localizedStatus = (value: string) => {
    const key = `status.${value}`;
    const translated = label(key);
    return translated === key ? statusLabel(value) : translated;
  };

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
      setNotice({ text: label('tracking.cancelled') });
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
      setNotice({ text: label('tracking.returnRequested') });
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
      await openSupportCase?.(orderId, `Help needed with order (status: ${localizedStatus(status)})`);
      setNotice({ text: label('tracking.caseOpened') });
    } catch (e) {
      setNotice({ text: friendlyError(e), isError: true });
    } finally {
      setCaseBusy(false);
    }
  };

  if (!order && !timeline) {
    return (
      <PageContainer narrow>
        <EmptyState title={label('tracking.orderNotFound')} subtitle={label('tracking.checkHistory')} action={<Link to="/orders">{label('tracking.orders')}</Link>} />
      </PageContainer>
    );
  }

  return (
    <PageContainer narrow>
      <main id="main">
        <p className="muted"><Link to="/orders">← {label('tracking.orders')}</Link></p>
        {timeline?.etaMinutes != null && (
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 .5rem' }}>
            {label('tracking.eta')}{' '}
            {liveEtaLabel(timeline, label) ?? label('home.minutes').replace('{minutes}', String(timeline.etaMinutes))}
            <span className="muted" style={{ fontSize: '.85rem', fontWeight: 400 }}>
              {' '}
              · {etaSourceLabel(timeline, label)}
            </span>
          </h1>
        )}
        {timeline?.riderFix && (
          <section className="card" style={{ marginTop: '.75rem' }} data-testid="tracking-map">
            {osmRiderMapUrl(timeline.riderFix.lat, timeline.riderFix.lng) ? (
              <iframe
                title={label('tracking.liveRiderMap')}
                /* Key on updatedAt: a new fix re-centers, no manual refresh. */
                key={timeline.riderFix.updatedAt}
                src={osmRiderMapUrl(timeline.riderFix.lat, timeline.riderFix.lng)}
                style={{ width: '100%', height: '260px', border: 0, borderRadius: '.5rem' }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            ) : (
              <p className="muted">{label('tracking.mapUnavailable')}</p>
            )}
            <p className="muted" data-testid="tracking-rider">
              {label('tracking.riderAt').replace('{lat}', timeline.riderFix.lat.toFixed(4)).replace('{lng}', timeline.riderFix.lng.toFixed(4))}
              {timeline.etaDistanceKm != null ? ` · ${label('tracking.distanceAway').replace('{distance}', timeline.etaDistanceKm.toFixed(1))}` : ''} · {label('tracking.updated').replace('{time}', relTime(timeline.riderFix.updatedAt, label))}
            </p>
          </section>
        )}
        <p style={{ fontWeight: 700 }}>{localizedStatus(status)}</p>
        {order && <p className="muted">{fmtPaisa(order.totalPaisa ?? 0)} · {label('orders.items').replace('{count}', String(order.items?.length ?? 0))}</p>}
        <ol className="tracking-steps">
          {steps.map((s, i) => (
            <li key={s} className={i <= idx ? 'is-done' : undefined}>
              {localizedStatus(s)}
            </li>
          ))}
        </ol>

        <section className="card" aria-labelledby="order-help-h" style={{ marginTop: '1rem' }}>
          <h2 id="order-help-h" style={{ fontSize: '1rem', margin: '0 0 .5rem' }}>{label('tracking.help')}</h2>

          <p className="muted" style={{ margin: '.25rem 0' }}>
            {label('tracking.payment')}:{' '}
            {payment?.status ? (
              <span className="badge">{localizedStatus(payment.status)}{payment.amountPaisa != null ? ` · ${fmtPaisa(payment.amountPaisa)}` : ''}</span>
            ) : (
              <span>{label('tracking.noPayment')}</span>
            )}
          </p>

          {isPostPickup(status) && (
            <p className="muted" style={{ margin: '.25rem 0' }}>
              {label('tracking.onTheWay')}
            </p>
          )}

          {canRequestReturn(status, windowMs) && (
            <div className="row" style={{ gap: '.5rem', marginTop: '.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label htmlFor="return-reason" className="muted" style={{ fontSize: '.85rem' }}>{label('tracking.itemProblem')}</label>
              <select
                id="return-reason"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                style={{ minHeight: '2.25rem' }}
              >
                {RETURN_REASON_CODES.map((code) => (
                  <option key={code} value={code}>{label(RETURN_REASON_KEYS[code])}</option>
                ))}
              </select>
              <button type="button" className="ghost" onClick={() => void handleReturn()} disabled={returnBusy} aria-busy={returnBusy}>
                {returnBusy ? label('tracking.submitting') : label('tracking.requestReturn')}
              </button>
            </div>
          )}

          <div className="row" style={{ gap: '.5rem', marginTop: '.5rem' }}>
            {canCancelOrder(status) && (
              <button type="button" className="ghost danger" onClick={() => void handleCancel()}>{label('tracking.cancel')}</button>
            )}
            <button type="button" className="ghost" onClick={() => void reorder?.(orderId)}>{repeatLabel}</button>
            <button type="button" className="ghost" onClick={() => void handleOpenCase()} disabled={caseBusy} aria-busy={caseBusy}>
              {caseBusy ? label('tracking.opening') : label('tracking.openCase')}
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
