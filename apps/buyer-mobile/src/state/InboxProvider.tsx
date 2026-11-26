import React, { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { createInboxSession } from './inboxSession';

export interface InboxNotification {
  id: string;
  read: boolean;
  title: string;
  body: string;
  createdAt: string;
  type: string;
}

export interface InboxContextValue {
  unreadCount: number;
  notifications: InboxNotification[];
  refresh: () => Promise<void>;
}

const InboxCtx = createContext<InboxContextValue | null>(null);

export function InboxProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const { loadInbox } = useBuyerApi();
  // A new token selects an empty snapshot before any effect can publish rows.
  const session = useMemo(() => createInboxSession(loadInbox, Boolean(token)), [loadInbox, token]);
  const notifications = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);

  useLayoutEffect(() => {
    session.activate();
    void session.refresh();
    return session.deactivate;
  }, [session]);

  const value = useMemo(() => ({
    notifications,
    unreadCount: notifications.filter((item) => !item.read).length,
    refresh: session.refresh,
  }), [notifications, session]);

  return <InboxCtx.Provider value={value}>{children}</InboxCtx.Provider>;
}

export function useInbox(): InboxContextValue {
  const ctx = useContext(InboxCtx);
  if (!ctx) throw new Error('useInbox must be used inside InboxProvider');
  return ctx;
}
