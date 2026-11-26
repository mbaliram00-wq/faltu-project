/**
 * FavoritesContext — buyer favorites state + API sync.
 * Account scope is local UI isolation only; the server authorizes requests.
 */
import React, { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { createFavoritesSession } from './favoritesSession';

export interface FavoritesContextValue {
  favorites: Set<string>;
  loading: boolean;
  toggleFavorite: (storeId: string, productId: string) => Promise<void>;
  removeFavorite: (productId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const FavoritesCtx = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const api = useBuyerApi();
  // Token rotation deliberately discards the previous in-memory UI snapshot.
  // Unlike keying the provider, this does not remount the navigation subtree.
  const session = useMemo(() => createFavoritesSession(api, Boolean(token)), [api, token]);
  const { favorites, loading } = useSyncExternalStore(
    session.subscribe, session.getSnapshot, session.getSnapshot,
  );

  useLayoutEffect(() => {
    session.activate();
    void session.refresh();
    return session.deactivate;
  }, [session]);

  const value = useMemo(() => ({
    favorites, loading, toggleFavorite: session.toggleFavorite,
    removeFavorite: session.removeFavorite, refresh: session.refresh,
  }), [favorites, loading, session]);

  return <FavoritesCtx.Provider value={value}>{children}</FavoritesCtx.Provider>;
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesCtx);
  if (!ctx) throw new Error('useFavorites must be used inside FavoritesProvider');
  return ctx;
}
