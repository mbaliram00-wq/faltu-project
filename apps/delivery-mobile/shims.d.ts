declare module 'react-native' {
  import type { ComponentType, ReactNode } from 'react';
  export interface ViewProps {
    style?: unknown;
    children?: ReactNode;
  }
  export const View: ComponentType<Record<string, unknown>>;
  export const Text: ComponentType<Record<string, unknown>>;
  export const TextInput: ComponentType<Record<string, unknown>>;
  export const Button: ComponentType<Record<string, unknown>>;
  export const FlatList: ComponentType<Record<string, unknown>>;
  export const SafeAreaView: ComponentType<Record<string, unknown>>;
  export const ActivityIndicator: ComponentType<Record<string, unknown>>;
  export const TouchableOpacity: ComponentType<Record<string, unknown>>;
  export const ScrollView: ComponentType<Record<string, unknown>>;
  export const Modal: ComponentType<
    Record<string, unknown> & {
      visible?: boolean;
      transparent?: boolean;
      animationType?: 'none' | 'slide' | 'fade';
    }
  >;
  export interface AnimatedValue {
    setValue(value: number): void;
    addListener(listener: (state: { value: number }) => void): string;
    removeListener(id: string): void;
    interpolate(config: Record<string, unknown>): unknown;
  }
  export const Animated: {
    View: ComponentType<Record<string, unknown>>;
    ScrollView: ComponentType<Record<string, unknown>>;
    event(
      argMapping: unknown[],
      config?: { useNativeDriver?: boolean },
    ): (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
    Value: new (value: number) => AnimatedValue;
    spring(
      value: unknown,
      config: Record<string, unknown>,
    ): { start(callback?: (result: { finished: boolean }) => void): void };
    timing(
      value: unknown,
      config: Record<string, unknown>,
    ): { start(callback?: (result: { finished: boolean }) => void): void };
  };
  export const StyleSheet: {
    create: <T>(s: T) => T;
    hairlineWidth: number;
    absoluteFill: Record<string, unknown>;
  };
  export const RefreshControl: ComponentType<Record<string, unknown>>;
  export const LogBox: {
    ignoreLogs(messages: string[]): void;
  };
  export const AccessibilityInfo: {
    isReduceTransparencyEnabled(): Promise<boolean>;
    isReduceMotionEnabled(): Promise<boolean>;
    announceForAccessibility(message: string): void;
    addEventListener(
      type: 'reduceTransparencyChanged' | 'reduceMotionChanged',
      handler: (enabled: boolean) => void,
    ): { remove(): void };
  };
  export const useWindowDimensions: () => { width: number; height: number };
  export const AppState: {
    currentState: string;
    addEventListener(type: 'change', handler: (state: string) => void): { remove(): void };
  };
  export const Alert: {
    alert: (
      title: string,
      message?: string,
      buttons?: { text: string; onPress?: () => void; style?: string }[],
    ) => void;
  };
  export const Platform: {
    OS: 'ios' | 'android' | 'web';
    select<T>(specifics: { ios?: T; android?: T; native?: T; default?: T }): T;
  };
  export const Share: {
    share(
      content: { message?: string; title?: string; url?: string },
      options?: { dialogTitle?: string; subject?: string },
    ): Promise<{ action: string }>;
  };
  export const Linking: {
    openURL(url: string): Promise<unknown>;
    canOpenURL(url: string): Promise<boolean>;
    openSettings(): void;
  };
  export const BackHandler: {
    addEventListener(
      type: 'hardwareBackPress',
      handler: () => boolean | undefined,
    ): { remove(): void };
  };
}
declare module 'expo-status-bar' {
  import type { ComponentType } from 'react';
  export const StatusBar: ComponentType<{ style?: string }>;
}
declare module 'expo' {
  export function registerRootComponent(c: unknown): void;
}
declare module 'expo-location' {
  export const Accuracy: { Balanced: number; High: number };
  export function getForegroundPermissionsAsync(): Promise<{ status: string; canAskAgain: boolean }>;
  export function requestForegroundPermissionsAsync(): Promise<{ status: string; canAskAgain: boolean }>;
  export function getCurrentPositionAsync(opts?: {
    accuracy?: number;
    mayShowUserSettingsDialog?: boolean;
  }): Promise<{ coords: { latitude: number; longitude: number; accuracy?: number | null } }>;
  export function hasServicesEnabledAsync(): Promise<boolean>;
  // Background tracking (active deliveries).
  export function getBackgroundPermissionsAsync(): Promise<{ status: string }>;
  export function requestBackgroundPermissionsAsync(): Promise<{ status: string }>;
  export function hasStartedLocationUpdatesAsync(taskName: string): Promise<boolean>;
  export function startLocationUpdatesAsync(
    taskName: string,
    opts?: {
      accuracy?: number;
      timeInterval?: number;
      distanceInterval?: number;
      showsBackgroundLocationIndicator?: boolean;
      foregroundService?: {
        notificationTitle: string;
        notificationBody: string;
        notificationColor?: string;
      };
    },
  ): Promise<void>;
  export function stopLocationUpdatesAsync(taskName: string): Promise<void>;
}
declare module 'expo-secure-store' {
  export function getItemAsync(key: string): Promise<string | null>;
  export function setItemAsync(key: string, value: string): Promise<void>;
  export function deleteItemAsync(key: string): Promise<void>;
}

declare const process: { env: Record<string, string | undefined> };

declare const localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
