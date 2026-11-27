import type { Notification } from '@faltu/api-client';

/** In-memory UI scope only. Authorization is enforced by the server. */
export function createInboxSession(load: () => Promise<Notification[]>, enabled: boolean) {
  let rows: Notification[] = [];
  let active = false;
  let generation = 0;
  let pending: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const getSnapshot = () => rows;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const refresh = (): Promise<void> => {
    if (!enabled || !active) return Promise.resolve();
    if (pending) return pending;
    const owner = generation;
    const current = () => active && owner === generation;
    const request = Promise.resolve().then(async () => {
      if (!current()) return;
      try {
        const result = await load();
        if (!current()) return;
        rows = Array.isArray(result) ? result : [];
        for (const listener of listeners) listener();
      } catch (error) {
        if (!current()) return;
        // Authorization denial invalidates private rows even if the token has
        // not yet changed. Transient transport failures retain the snapshot.
        if (typeof error === 'object' && error !== null && 'status' in error &&
            (error.status === 401 || error.status === 403)) {
          rows = [];
          for (const listener of listeners) listener();
        }
      }
    }).finally(() => {
      if (current() && pending === request) pending = null;
    });
    pending = request;
    return request;
  };

  const activate = () => { active = true; };
  const deactivate = () => {
    active = false;
    generation += 1;
    pending = null;
    rows = [];
  };

  return { getSnapshot, subscribe, refresh, activate, deactivate };
}
