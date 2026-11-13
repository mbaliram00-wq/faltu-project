/**
 * FavoritesContext — buyer favorites state + API sync.
 * AD-07: extracted from SearchScreen.
 * G8: fixed stale closure — use ref to track current set for API decision.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';

export interface FavoritesContextValue {
  favorites: Set<string>;
  loading: boolean;
  toggleFavorite: (storeId: string, productId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const FavoritesCtx = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const api = useBuyerApi();

  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  // G8: ref always holds the latest favorites set for API decisions
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;

  const load = useCallback(async () => {
    // Signed out: drop the previous account's hearts — an early return here
    // would keep showing them on every surface while logged out.
    if (!token) {
      setFavorites(new Set());
      return;
    }
    setLoading(true);
    try {
      const result = await api.listFavorites();
      setFavorites(new Set(result.items.map((i: any) => String(i.productId))));
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  useEffect(() => {
    void load();
  }, [load]);

  // G8: use ref to avoid stale closure in API decision
  const toggleFavorite = useCallback(
    async (storeId: string, productId: string) => {
      const id = String(productId);
      const wasFavorited = favoritesRef.current.has(id);
      // Optimistic update
      setFavorites((prev) => {
        const next = new Set(prev);
        if (wasFavorited) next.delete(id); else next.add(id);
        return next;
      });
      try {
        if (wasFavorited) {
          await api.removeFavorite(id);
        } else {
          await api.addFavorite(storeId, id);
        }
      } catch {
        // Rollback
        setFavorites((prev) => {
          const next = new Set(prev);
          if (wasFavorited) next.add(id); else next.delete(id);
          return next;
        });
      }
    },
    [api],
  );

  return (
    <FavoritesCtx.Provider value={{ favorites, loading, toggleFavorite, refresh: load }}>
      {children}
    </FavoritesCtx.Provider>
  );
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesCtx);
  if (!ctx) throw new Error('useFavorites must be used inside FavoritesProvider');
  return ctx;
}
