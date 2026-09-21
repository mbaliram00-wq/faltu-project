import { useLocation, useSearchParams } from 'react-router-dom';
import { useStore } from '../../state/store';

const SORTS: { id: string; label: string }[] = [
  { id: 'name', label: 'Relevance' },
  { id: 'delivery_time', label: 'Delivery time' },
  { id: 'rating', label: 'Rating' },
  { id: 'price_asc', label: 'Price' },
  { id: 'popularity', label: 'Popularity' },
];

export function FilterBar({ variant = 'chips' }: { variant?: 'chips' | 'sidebar' }) {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const onSearch = pathname === '/search';
  const mode = useStore((s) => s.serviceMode ?? 'grocery');
  const sort = useStore((s) => s.productSort ?? 'name');
  const veg = useStore((s) => s.vegOnlyFilter ?? null);
  const inStock = useStore((s) => s.productInStockOnly ?? false);
  const category = useStore((s) => s.productCategory ?? '');
  const setSort = useStore((s) => s.setProductSort);
  const setVeg = useStore((s) => s.setVegFilter);
  const setStock = useStore((s) => s.setInStockOnly);
  const setCat = useStore((s) => s.setProductCategory);
  const active = sort !== 'name' || veg != null || inStock || Boolean(category);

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
      {mode === 'restaurants' && (
        <div className="filter-group" role="group" aria-label="Diet">
          <button type="button" className={`filter-chip${veg === null ? ' filter-chip--active' : ''}`} onClick={() => { void setVeg?.(null); write({ veg: null }); }}>All</button>
          <button type="button" className={`filter-chip${veg === true ? ' filter-chip--active' : ''}`} onClick={() => { void setVeg?.(true); write({ veg: '1' }); }}>Vegetarian</button>
          <button type="button" className={`filter-chip${veg === false ? ' filter-chip--active' : ''}`} onClick={() => { void setVeg?.(false); write({ veg: '0' }); }}>Non-veg</button>
        </div>
      )}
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
            void setVeg?.(null);
            void setStock?.(false);
            void setCat?.('');
            write({ sort: null, veg: null, stock: null, cat: null });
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
