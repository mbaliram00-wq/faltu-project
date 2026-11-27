/**
 * CatalogContext — extracted from HomeContext (G4).
 * Holds catalog data (products, categories, stores) separately
 * to reduce unnecessary re-renders in HomeContext consumers.
 */
import React, { createContext, useContext, useState, useCallback, useMemo, useRef, useLayoutEffect, type ReactNode } from 'react';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useSecureAuth } from './SecureAuthProvider';
import { useLocation } from './LocationContext';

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
  const { token, loading: authLoading } = useSecureAuth();
  const { lat, lng, citySlug, serviceable, serviceableStoreIds } = useLocation();
  const eligibilityKey = JSON.stringify(serviceableStoreIds == null ? null : [...serviceableStoreIds].map(String).sort());
  const scope = useMemo(() => ({}), [api, token, authLoading, lat, lng, citySlug, serviceable, eligibilityKey]);
  const activeScope = useRef<object | null>(null);
  const productRequest = useRef(0);
  const storeRequest = useRef(0);
  const queryKey = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ scope: object; products: any[]; categories: any[]; searchBackend: string } | null>(null);
  const [directory, setDirectory] = useState<{ scope: object; stores: any[] } | null>(null);

  useLayoutEffect(() => {
    activeScope.current = scope;
    queryKey.current = null;
    setMenu(null);
    setDirectory(null);
    return () => {
      activeScope.current = null;
      productRequest.current += 1;
      storeRequest.current += 1;
    };
  }, [scope]);

  const loadProducts = useCallback(async (sid: string, q: string, cat: string) => {
    if (activeScope.current !== scope) throw new Error('Catalog read superseded');
    const requestId = ++productRequest.current;
    const key = JSON.stringify([sid, q.trim(), cat]);
    if (activeScope.current === scope && queryKey.current !== key) {
      queryKey.current = key;
      setMenu(null);
    }
    const result = await api.searchCatalog(sid, {
      ...(q.trim() ? { q: q.trim() } : {}),
      ...(cat ? { category: cat } : {}),
    });
    if (activeScope.current === scope && requestId === productRequest.current) {
      setMenu({
        scope,
        products: (result.products ?? []).filter((p) => String(p.storeId) === String(sid)),
        categories: result.categories ?? [],
        searchBackend: result.backend ?? '',
      });
    }
    return result;
  }, [api, scope]);

  const loadStores = useCallback(async () => {
    if (activeScope.current !== scope) throw new Error('Directory read superseded');
    const requestId = ++storeRequest.current;
    const stores = await api.listStores();
    if (activeScope.current === scope && requestId === storeRequest.current) setDirectory({ scope, stores });
    return stores;
  }, [api, scope]);

  const visibleMenu = menu?.scope === scope ? menu : null;
  const visibleDirectory = directory?.scope === scope ? directory : null;
  const value = useMemo(() => ({
    products: visibleMenu?.products ?? [],
    categories: visibleMenu?.categories ?? [],
    stores: visibleDirectory?.stores ?? [],
    searchBackend: visibleMenu?.searchBackend ?? '',
    loadProducts, loadStores,
  }), [visibleMenu, visibleDirectory, loadProducts, loadStores]);
  return <CatalogCtx.Provider value={value}>{children}</CatalogCtx.Provider>;
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogCtx);
  if (!ctx) throw new Error('useCatalog must be used inside CatalogProvider');
  return ctx;
}
