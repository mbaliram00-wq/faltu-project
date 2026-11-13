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
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { flushPendingLogoutRevocations, useSecureAuth } from './SecureAuthProvider';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { toast } from '../components/ToastContainer';
import { getApiClient } from '../infrastructure/apiClient';
import { logEvent, logError } from '../observability/logger';

// type, not interface: type aliases carry the implicit index signature the
// navigation ParamListBase constraint requires.
type TabParamList = { Home: undefined; Search: undefined; Cart: undefined; Orders: undefined; Profile: undefined }; // eslint-disable-line @typescript-eslint/consistent-type-definitions

export interface NotificationContextValue {
  pushToken: string | null;
  permissionStatus: Notifications.PermissionStatus | null;
  requestPermission: () => Promise<Notifications.PermissionStatus>;
}

const NotificationCtx = createContext<NotificationContextValue | null>(null);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const PUSH_DEVICE_TOKEN_KEY = 'faltu_push_device_token';

async function rememberPushToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(PUSH_DEVICE_TOKEN_KEY, token);
  } catch (e) {
    logError('push_token_secure_store_failed', e);
  }
}

async function registerToken(token: string, authenticated: boolean): Promise<boolean> {
  await rememberPushToken(token);
  if (!authenticated) return false;
  try {
    await getApiClient().registerDeviceToken(token, Platform.OS);
    logEvent('push_token_registered');
    return true;
  } catch (e) {
    // Observable failure, no token/credential material in the message.
    logError('device_token_registration_deferred', e);
    return false;
  }
}



export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const nav = useNavigation<BottomTabNavigationProp<TabParamList>>();
  const { token: authToken } = useSecureAuth();
  const [pushToken, setPushToken] = useState<string | null>(null);
  const registeredForSessionRef = useRef('');
  const [permissionStatus, setPermissionStatus] = useState<Notifications.PermissionStatus | null>(null);
  const notificationListenerRef = useRef<Notifications.EventSubscription | null>(null);
  const responseListenerRef = useRef<Notifications.EventSubscription | null>(null);

  const requestPermission = useCallback(async (): Promise<Notifications.PermissionStatus> => {
    const result = await Notifications.requestPermissionsAsync();
    const status = (result as any).status as Notifications.PermissionStatus;
    setPermissionStatus(status);
    // Acquire + register the Expo push token once permission is granted, so a
    // user who grants permission after boot (not just at boot) still gets push.
    if (status === Notifications.PermissionStatus.GRANTED && !pushToken) {
      const projectId = resolveEasProjectId(Constants.expoConfig, (Constants as any).easConfig);
      if (projectId) {
        try {
          const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
          setPushToken(data);
          await rememberPushToken(data);
        } catch (err) {
          logError('push_registration_failed', err);
        }
      }
    }
    return status;
  }, [pushToken]);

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
          logEvent('push_not_configured', { reason: 'missing_eas_project_id' });
          return;
        }
        try {
          const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
          setPushToken(data);
          await rememberPushToken(data);
        } catch (err) {
          // Never print the token; error text is provider-SDK text (e.g. missing Firebase config).
          logError('push_registration_failed', err);
        }
      }
    })();

    const tokenSubscription = Notifications.addPushTokenListener((deviceToken) => {
      const value = typeof deviceToken.data === 'string' ? deviceToken.data.trim() : '';
      if (!value) return;
      setPushToken(value);
      void rememberPushToken(value);
    });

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
      tokenSubscription.remove();
    };
  }, [nav]);

  const registerCurrentToken = useCallback(async () => {
    if (!authToken || !pushToken) return;
    const key = authToken + ':' + pushToken;
    if (registeredForSessionRef.current === key) return;
    // Drain the previous account's revocation before assigning this token to
    // the new account. A failed drain is retried on the next foreground.
    const previousAccountRevoked = await flushPendingLogoutRevocations();
    if (!previousAccountRevoked) return;
    const registered = await registerToken(pushToken, Boolean(authToken));
    if (registered) registeredForSessionRef.current = key;
  }, [authToken, pushToken]);

  useEffect(() => {
    void registerCurrentToken();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void registerCurrentToken();
    });
    return () => subscription.remove();
  }, [registerCurrentToken]);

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
