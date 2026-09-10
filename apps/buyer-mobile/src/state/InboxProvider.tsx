import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from '../hooks/useAuth';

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
  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!token) return;
    const api = getApiClient();
    try {
      const inbox = await api.listNotifications({ limit: 20 });
      setNotifications(inbox as InboxNotification[]);
      setUnreadCount(inbox.filter((n: any) => !n.read).length);
    } catch {
      setNotifications([]);
      setUnreadCount(0);
    }
  }, [token]);

  useEffect(() => {
    if (token) void refresh();
  }, [token, refresh]);

  return (
    <InboxCtx.Provider value={{ unreadCount, notifications, refresh }}>
      {children}
    </InboxCtx.Provider>
  );
}

export function useInbox(): InboxContextValue {
  const ctx = useContext(InboxCtx);
  if (!ctx) throw new Error('useInbox must be used inside InboxProvider');
  return ctx;
}
