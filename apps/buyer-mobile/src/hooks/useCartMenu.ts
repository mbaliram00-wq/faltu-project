import { useEffect, useRef, useState } from 'react';
import type { Cart, StoreProduct } from '@faltu/api-client';

type SearchMenu = (storeId: string, options: Record<string, never>) => Promise<{ products: StoreProduct[] }>;
const EMPTY_MENU: StoreProduct[] = [];

/** Enrichment only; stock and checkout quotes remain server-authoritative. */
export function useCartMenu(
  cart: Cart | null,
  catalog: readonly Pick<StoreProduct, 'id' | 'storeId'>[],
  searchCatalog: SearchMenu,
): StoreProduct[] {
  const storeId = cart?.items.length && cart.storeId ? String(cart.storeId) : null;
  const scope = storeId ? JSON.stringify([cart?.userId, storeId]) : null;
  const missing = Boolean(storeId && cart?.items.some((line) =>
    !catalog.some((product) => String(product.storeId) === storeId && String(product.id) === String(line.productId)),
  ));
  const [snapshot, setSnapshot] = useState<{ scope: string; source: SearchMenu; rows: StoreProduct[] } | null>(null);
  const requestRef = useRef<object | null>(null);

  // Invalidate on owner/outlet/source changes and unmount, not quantity edits.
  useEffect(() => {
    setSnapshot(null);
    return () => { requestRef.current = null; };
  }, [scope, searchCatalog]);

  useEffect(() => {
    if (!scope || !storeId || !missing || requestRef.current) return;
    const request = {};
    requestRef.current = request;
    void searchCatalog(storeId, {}).then((result) => {
      if (requestRef.current !== request) return;
      setSnapshot({
        scope, source: searchCatalog,
        rows: (result.products ?? []).filter((product) => String(product.storeId) === storeId),
      });
    }).catch(() => {
      // A later cart/catalog refresh can retry, without a tight retry loop.
      if (requestRef.current === request) requestRef.current = null;
    });
  }, [scope, storeId, missing, searchCatalog, cart, catalog]);

  return scope && snapshot?.scope === scope && snapshot.source === searchCatalog
    ? snapshot.rows
    : EMPTY_MENU;
}
