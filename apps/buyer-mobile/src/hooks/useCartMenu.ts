import { useEffect, useRef, useState } from 'react';
import type { Cart, StoreProduct } from '@faltu/api-client';

type SearchMenu = (storeId: string, options: Record<string, never>) => Promise<{ products: StoreProduct[] }>;
const EMPTY_MENU: StoreProduct[] = [];

/** Enrichment only; stock and checkout quotes remain server-authoritative. */
export function useCartMenu(
  cart: Cart | null,
  catalog: readonly Pick<StoreProduct, 'id' | 'storeId'>[],
  searchCatalog: SearchMenu,
  getProduct: (id: string) => Promise<StoreProduct>,
): StoreProduct[] {
  const storeId = cart?.items.length && cart.storeId ? String(cart.storeId) : null;
  const missing = [...new Set(cart?.items.map(line => line.productId))].filter(id =>
    !catalog.some(product => product.storeId === storeId && product.id === id),
  );
  const scope = storeId && missing.length ? JSON.stringify([cart?.userId, storeId, missing]) : null;
  const [snapshot, setSnapshot] = useState<{ scope: string; source: SearchMenu; rows: StoreProduct[] } | null>(null);
  const requestRef = useRef<object | null>(null);

  // Invalidate on owner/outlet/source changes and unmount, not quantity edits.
  useEffect(() => {
    setSnapshot(null);
    return () => { requestRef.current = null; };
  }, [scope, searchCatalog, getProduct]);

  useEffect(() => {
    if (!scope || !storeId || requestRef.current) return;
    const request = {};
    requestRef.current = request;
    void searchCatalog(storeId, {}).then(async (result) => {
      const rows = result.products.filter(product => product.storeId === storeId);
      // Search omits the last pack held by this buyer. Detail supplies price and name only.
      let incomplete = false;
      for (const id of missing) {
        if (requestRef.current !== request) return;
        if (rows.some(product => product.id === id)) continue;
        const product = await getProduct(id).catch(() => null);
        if (product?.id === id && product.storeId === storeId) rows.push(product);
        else incomplete = true;
      }
      if (requestRef.current !== request) return;
      setSnapshot({ scope, source: searchCatalog, rows });
      if (incomplete) requestRef.current = null;
    }).catch(() => {
      // A later cart/catalog refresh can retry, without a tight retry loop.
      if (requestRef.current === request) requestRef.current = null;
    });
  }, [scope, storeId, searchCatalog, getProduct, cart, catalog]);

  return scope && snapshot?.scope === scope && snapshot.source === searchCatalog
    ? snapshot.rows
    : EMPTY_MENU;
}
