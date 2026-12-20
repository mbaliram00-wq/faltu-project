/**
 * Client-side favorites session. Server authentication/authorization remains
 * authoritative. A new access token creates a new UI scope; no token is stored here.
 */
import type { useBuyerApi } from '../hooks/useBuyerApi';

type FavoritesApi = Pick<ReturnType<typeof useBuyerApi>, 'listFavorites' | 'addFavorite' | 'removeFavorite'>;

interface Snapshot {
  favorites: Set<string>;
  loading: boolean;
}

export function createFavoritesSession(api: FavoritesApi, enabled: boolean, onMutationFailure: () => void = () => undefined) {
  let snapshot: Snapshot = { favorites: new Set<string>(), loading: enabled };
  const listeners = new Set<() => void>();
  let active = false;
  let generation = 0;
  let loaded = false;
  let readInFlight: Promise<void> | null = null;
  let tail = Promise.resolve();
  const pending = new Map<string, Promise<void>>();

  const isCurrent = (owner: number) => active && owner === generation;
  const publish = (favorites: Set<string>, loading: boolean) => {
    snapshot = { favorites, loading };
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const getSnapshot = () => snapshot;

  const read = () => {
    if (!enabled || !active) return Promise.resolve();
    if (readInFlight) return readInFlight;
    const owner = generation;
    publish(snapshot.favorites, true);
    const request = Promise.resolve().then(async () => {
      if (!isCurrent(owner)) return;
      try {
        const result = await api.listFavorites();
        if (!isCurrent(owner)) return;
        const confirmed = new Set(result.items.map((item) => String(item.productId)));
        loaded = true;
        publish(confirmed, false);
      } catch {
        // A transport failure is not an empty server list.
        if (isCurrent(owner)) publish(snapshot.favorites, false);
      }
    }).finally(() => {
      if (isCurrent(owner) && readInFlight === request) readInFlight = null;
    });
    readInFlight = request;
    return request;
  };

  const refresh = (): Promise<void> => {
    if (!enabled || !active) return Promise.resolve();
    if (!pending.size) return read();
    const owner = generation;
    // Writes return the full server list. Wait for queued writes before a read.
    return tail.then(() => isCurrent(owner) ? refresh() : undefined);
  };

  const mutate = (storeId: string, productId: string, removeOnly: boolean): Promise<void> => {
    if (!enabled || !active) return Promise.resolve();
    const id = String(productId);
    const existing = pending.get(id);
    if (existing) return existing;
    const owner = generation;
    // The server uses read-modify-write persistence. Serialize distinct writes
    // in this provider and coalesce repeated taps on the same product.
    const task = tail.then(async () => {
      if (!isCurrent(owner)) return;
      if (readInFlight || !loaded) await read();
      if (!isCurrent(owner)) return;
      if (!loaded) {
        onMutationFailure();
        return;
      }
      const before = snapshot.favorites;
      const wasFavorited = removeOnly || before.has(id);
      const optimistic = new Set(before);
      if (wasFavorited) optimistic.delete(id); else optimistic.add(id);
      publish(optimistic, false);
      try {
        const result = wasFavorited
          ? await api.removeFavorite(id)
          : await api.addFavorite(storeId, id);
        if (isCurrent(owner)) {
          // Server response includes ordering/cap eviction; it is authoritative.
          publish(new Set(result.items.map((item) => String(item.productId))), false);
        }
      } catch {
        if (!isCurrent(owner)) return;
        // The write may have committed even though its response was lost.
        // Never repeat the mutation. Reconcile with one authoritative read;
        // block later toggles until the server snapshot is known again.
        loaded = false;
        publish(before, false);
        await read();
        if (!isCurrent(owner)) return;
        if (!loaded || snapshot.favorites.has(id) !== !wasFavorited) onMutationFailure();
      }
    }).finally(() => {
      if (isCurrent(owner) && pending.get(id) === task) pending.delete(id);
    });
    pending.set(id, task);
    tail = task;
    return task;
  };

  const toggleFavorite = (storeId: string, productId: string) => mutate(storeId, productId, false);
  const removeFavorite = (productId: string) => mutate('', productId, true);

  const activate = () => { active = true; };
  const deactivate = () => {
    active = false;
    generation += 1;
    loaded = false;
    readInFlight = null;
    pending.clear();
    tail = Promise.resolve();
    snapshot = { favorites: new Set<string>(), loading: enabled };
  };

  return { subscribe, getSnapshot, refresh, toggleFavorite, removeFavorite, activate, deactivate };
}
