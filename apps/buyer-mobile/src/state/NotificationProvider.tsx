/**
 * NotificationProvider — FCM/APNs push notification handling.
 * AD-17: permission, token acquisition, foreground handler, tap → navigate.
 * P2-10: Android notification channels registered at boot.
 * Works alongside InboxProvider (FCM token ↔ backend registration still needed on backend).
 */
import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { resolveEasProjectId } from '../utils/expoProjectId';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { toast } from '../components/ToastContainer';
import { getApiClient } from '../infrastructure/apiClient';

type TabParamList = { Home: undefined; Search: undefined; Cart: undefined; Orders: undefined; Profile: undefined };

export interface NotificationContextValue {
  pushToken: string | null;
  permissionStatus: Notifications.PermissionStatus | null;
  requestPermission: () => Promise<Notifications.PermissionStatus>;
}

const NotificationCtx = createContext<NotificationContextValue | null>(null);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function registerToken(token: string): Promise<void> {
  try {
    await getApiClient().registerDeviceToken(token, Platform.OS);
  } catch { /* non-fatal — token registration deferred */ }
}



export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const nav = useNavigation<BottomTabNavigationProp<TabParamList>>();
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<Notifications.PermissionStatus | null>(null);
  const notificationListenerRef = useRef<Notifications.EventSubscription | null>(null);
  const responseListenerRef = useRef<Notifications.EventSubscription | null>(null);

  const requestPermission = useCallback(async (): Promise<Notifications.PermissionStatus> => {
    const result = await Notifications.requestPermissionsAsync();
    const status = (result as any).status as Notifications.PermissionStatus;
    setPermissionStatus(status);
    return status;
  }, []);

  useEffect(() => {
    void (async () => {
      // P2-10: register Android notification channels
      if (Notifications.setNotificationChannelAsync) {
        await Notifications.setNotificationChannelAsync('orders', {
          name: 'Orders',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250],
        });
        await Notifications.setNotificationChannelAsync('payments', {
          name: 'Payments',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250],
        });
        await Notifications.setNotificationChannelAsync('promotions', {
          name: 'Promotions',
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      }

      const result = await Notifications.getPermissionsAsync();
      const status = (result as any).status as Notifications.PermissionStatus;
      setPermissionStatus(status);
      if (status === Notifications.PermissionStatus.GRANTED) {
        const projectId = resolveEasProjectId(Constants.expoConfig, (Constants as any).easConfig);
        if (!projectId) {
          // Do NOT substitute a placeholder — a missing project ID means push
          // token registration cannot succeed. Surface the error and stop.
          console.warn('Push notifications are not configured: missing EAS project ID in app.config.ts (extra.eas.projectId).');
          return;
        }
        const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
        setPushToken(data);
        await registerToken(data);
      }
    })();

    notificationListenerRef.current = Notifications.addNotificationReceivedListener((notification) => {
      toast('info', notification.request.content.title ?? 'Notification');
    });

    responseListenerRef.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, string>;
      const screen = (data?.screen ?? 'home').toLowerCase();
      const id = data?.id;
      if (screen === 'orders' || id) {
        nav.navigate('orders' as never);
      } else if (screen === 'cart') {
        nav.navigate('cart' as never);
      } else {
        nav.navigate('home' as never);
      }
    });

    return () => {
      notificationListenerRef.current?.remove();
      responseListenerRef.current?.remove();
    };
  }, [nav]);

  return (
    <NotificationCtx.Provider value={{ pushToken, permissionStatus, requestPermission }}>
      {children}
    </NotificationCtx.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationCtx);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
