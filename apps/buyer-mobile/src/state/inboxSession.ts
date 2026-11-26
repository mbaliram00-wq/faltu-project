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
      } catch {
        // Preserve the last confirmed rows for this scope during a transient failure.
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
