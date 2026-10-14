import { useLocation, useSearchParams } from 'react-router-dom';
import { useStore } from '../../state/store';

// Only sorts the server honors (name|price_asc|price_desc).
// rating/delivery_time/popularity chips used to activate and silently do nothing.
const SORTS: { id: string; label: string }[] = [
  { id: 'name', label: 'Relevance' },
  { id: 'price_asc', label: 'Price ↑' },
  { id: 'price_desc', label: 'Price ↓' },
];

export function FilterBar({ variant = 'chips' }: { variant?: 'chips' | 'sidebar' }) {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const onSearch = pathname === '/search';
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const sort = useStore((s) => s.productSort ?? 'name');
  const inStock = useStore((s) => s.productInStockOnly ?? false);
  const category = useStore((s) => s.productCategory ?? '');
  const setSort = useStore((s) => s.setProductSort);
  const setStock = useStore((s) => s.setInStockOnly);
  const setCat = useStore((s) => s.setProductCategory);
  const active = sort !== 'name' || inStock || Boolean(category);

  const write = (patch: Record<string, string | null>) => {
    if (!onSearch) return;
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const body = (
    <>
      <div className="filter-group" role="group" aria-label="Sort">
        {SORTS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`filter-chip${sort === s.id ? ' filter-chip--active' : ''}`}
            aria-pressed={sort === s.id}
            onClick={() => {
              void setSort?.(s.id);
              write({ sort: s.id === 'name' ? null : s.id });
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      {mode === 'grocery' && (
        <div className="filter-group" role="group" aria-label="Stock">
          <button type="button" className={`filter-chip${!inStock ? ' filter-chip--active' : ''}`} onClick={() => { void setStock?.(false); write({ stock: null }); }}>All</button>
          <button type="button" className={`filter-chip${inStock ? ' filter-chip--active' : ''}`} onClick={() => { void setStock?.(true); write({ stock: '1' }); }}>In stock</button>
        </div>
      )}
      {active && (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            void setSort?.('name');
            void setStock?.(false);
            void setCat?.('');
            write({ sort: null, stock: null, cat: null });
          }}
        >
          Clear all
        </button>
      )}
    </>
  );

  if (variant === 'sidebar') {
    return <aside className="filter-sidebar" aria-label="Filters">{body}</aside>;
  }
  return <div className="filter-chips" role="group" aria-label="Filters">{body}</div>;
}
