/**
 * CatalogContext — extracted from HomeContext (G4).
 * Holds catalog data (products, categories, stores) separately
 * to reduce unnecessary re-renders in HomeContext consumers.
 */
import React, { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { useBuyerApi } from '../hooks/useBuyerApi';

export interface CatalogContextValue {
  products: any[];
  categories: any[];
  stores: any[];
  searchBackend: string;
  loadProducts: (sid: string, q: string, cat: string) => Promise<any>;
  loadStores: () => Promise<any[]>;
}

const CatalogCtx = createContext<CatalogContextValue | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const api = useBuyerApi();
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [searchBackend, setSearchBackend] = useState('');

  const loadProducts = useCallback(
    async (sid: string, q: string, cat: string) => {
      const result = await api.searchCatalog(sid, {
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(cat ? { category: cat } : {}),
      });
      setProducts(result.products);
      setCategories(result.categories ?? []);
      setSearchBackend(result.backend ?? '');
      return result;
    },
    [api],
  );

  const loadStores = useCallback(async () => {
    const s = await api.listStores();
    setStores(s);
    return s;
  }, [api]);

  return (
    <CatalogCtx.Provider value={{ products, categories, stores, searchBackend, loadProducts, loadStores }}>
      {children}
    </CatalogCtx.Provider>
  );
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogCtx);
  if (!ctx) throw new Error('useCatalog must be used inside CatalogProvider');
  return ctx;
}
