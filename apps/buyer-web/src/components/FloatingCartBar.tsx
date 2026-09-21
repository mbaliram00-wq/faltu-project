import { useStore } from '../state/store';
import { useLocation, Link } from 'react-router-dom';

export function FloatingCartBar() {
  const cart = useStore((s) => s.cart);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const cartTotals = useStore((s) => s.cartTotals);
  const startCheckout = useStore((s) => s.startCheckout);
  const { pathname } = useLocation();

  const items = cart?.items ?? [];
  const count = items.reduce((sum, i) => sum + i.quantity, 0);
  const totals = cartTotals?.();

  if (!count || pathname === '/cart' || pathname === '/checkout') return null;

  return (
    <div className="floating-cart-bar" role="region" aria-label="Cart summary">
      <span>{count} item{count > 1 ? 's' : ''} · {totals ? fmtPaisa(totals.totalPaisa) : ''}</span>
      <span style={{ display: 'flex', gap: '.5rem' }}>
        <Link to="/cart">View cart</Link>
        <button type="button" className="primary" onClick={() => startCheckout?.()}>Checkout</button>
      </span>
    </div>
  );
}
