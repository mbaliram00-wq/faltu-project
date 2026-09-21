import type { ProductListBlock } from '../schema';

/**
 * Product list block — placeholder that renders a loading state.
 * The actual product list is still managed by the vanilla code.
 * This block exists to reserve a slot in the SDUI layout for
 * future extraction of the product list into React.
 */
export default function ProductListBlockComponent(props: ProductListBlock) {
  return (
    <section className="card" aria-label={props.title ?? 'Products'} id="products">
      <div className="skeleton-rows">
        <div className="skeleton-row" style={{ height: 24, width: '40%' }} />
        <div className="skeleton-row" style={{ height: 80 }} />
        <div className="skeleton-row" style={{ height: 80 }} />
        <div className="skeleton-row" style={{ height: 80 }} />
      </div>
    </section>
  );
}
