import { Link } from 'react-router-dom';
import { useStore } from '../state/store';
import { Card } from './ui/Card';
import { Badge } from './ui/Badge';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { PageContainer } from './ui/PageContainer';
import { statusLabel } from '../lib/labels';
import { canCancelOrder } from '../lib/orderHelp';
import { useWebLocale } from './ui/LocaleProvider';

const VARIANT: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  DELIVERED: 'success',
  IN_TRANSIT: 'info',
  PICKED_UP: 'info',
  PAYMENT_CONFIRMED: 'info',
  CANCELLED: 'error',
  REFUNDED: 'neutral',
  RETURNED: 'error',
};

export function OrderHistoryPage() {
  const { locale, t } = useWebLocale();
  const orders = useStore((s) => s.recentOrders ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const reorder = useStore((s) => s.reorderOrder);
  const cancelOrder = useStore((s) => s.cancelOrder);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const repeatLabel = mode === 'grocery' ? t('orders.buyAgain') : t('orders.orderAgain');
  const localizedStatus = (value: string) => {
    const key = `status.${value}`;
    const translated = t(key);
    return translated === key ? statusLabel(value) : translated;
  };
  const dateLocale = locale === 'en' ? 'en-IN' : 'hi-IN';

  if (bootLoading) {
    return <PageContainer narrow><Skeleton /><Skeleton /><Skeleton /></PageContainer>;
  }

  if (!orders.length) {
    return (
      <PageContainer narrow>
        <EmptyState title={t('orders.emptyTitle')} subtitle={t('orders.emptySubtitle')} action={<Link to="/">{t('orders.browse')}</Link>} />
      </PageContainer>
    );
  }

  return (
    <PageContainer narrow>
      <h1 style={{ fontSize: '1.25rem', margin: '0 0 1rem' }}>{t('orders.title')}</h1>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem' }}>
        {orders.map((order) => {
          const status = String(order.status ?? '');
          const trackable = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(status);
          const cancellable = canCancelOrder(status);
          return (
            <Card key={String(order.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '.75rem' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{(order as { storeName?: string }).storeName ?? `Order ${String(order.id).slice(0, 8)}`}</div>
                  <div className="muted" style={{ fontSize: '.8rem' }}>
                    {order.createdAt ? new Date(order.createdAt).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                  </div>
                  <div className="muted" style={{ fontSize: '.8rem' }}>{t('orders.items').replace('{count}', String(order.items?.length ?? 0))}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <Badge variant={VARIANT[status] ?? 'neutral'}>{localizedStatus(status)}</Badge>
                  <div style={{ fontWeight: 600, marginTop: '.25rem' }}>{fmtPaisa(order.totalPaisa ?? 0)}</div>
                </div>
              </div>
              <div className="row" style={{ marginTop: '.5rem', gap: '.5rem' }}>
                {trackable && <Link to={`/orders/${order.id}`} className="primary" style={{ padding: '.35rem .75rem', textDecoration: 'none' }}>{t('orders.track')}</Link>}
                {!trackable && <Link to={`/orders/${order.id}`}>{t('orders.help')}</Link>}
                {cancellable && (
                  <button
                    type="button"
                    className="ghost danger"
                    onClick={() => void cancelOrder?.(String(order.id)).catch(() => undefined)}
                  >
                    {t('orders.cancel')}
                  </button>
                )}
                <button type="button" className="ghost" onClick={() => void reorder?.(String(order.id))}>{repeatLabel}</button>
              </div>
            </Card>
          );
        })}
      </div>
    </PageContainer>
  );
}
