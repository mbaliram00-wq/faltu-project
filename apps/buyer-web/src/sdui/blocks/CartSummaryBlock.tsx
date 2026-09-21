import { useStore } from '../../state/store';

/**
 * Cart summary block — renders a compact cart preview in the SDUI layout.
 * Reads cart state from the shared store.
 */
export default function CartSummaryBlockComponent() {
  const cart = useStore((s) => s.cart);
  const products = useStore((s) => s.products ?? []);

  if (!cart?.items?.length) return null;

  const count = cart.items.reduce((s, i) => s + i.quantity, 0);
  const total = cart.items.reduce((sum, i) => {
    const p = products.find((pr) => pr.id === i.productId);
    return sum + (p?.pricePaisa ?? 0) * i.quantity;
  }, 0);

  return (
    <section className="card cart-section" aria-label="Cart summary" id="cart-section">
      <h2>Cart ({count})</h2>
      <div style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', marginTop: '0.5rem' }}>
        {cart.items.map((item) => {
          const product = products.find((p) => p.id === item.productId);
          return (
            <div key={item.productId} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0' }}>
              <span>{product?.name ?? item.productId.slice(0, 8)} × {item.quantity}</span>
              <span>₹{((product?.pricePaisa ?? 0) * item.quantity / 100).toFixed(0)}</span>
            </div>
          );
        })}
        <div style={{ borderTop: '1px solid var(--color-border)', marginTop: '0.5rem', paddingTop: '0.5rem', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
          <span>Total</span>
          <span>₹{(total / 100).toFixed(0)}</span>
        </div>
      </div>
    </section>
  );
}
