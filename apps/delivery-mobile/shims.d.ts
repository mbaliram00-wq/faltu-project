declare module 'react-native' {
  import type { ComponentType, ReactNode } from 'react';
  export const View: ComponentType<Record<string, unknown>>;
  export const Text: ComponentType<Record<string, unknown>>;
  export const TextInput: ComponentType<Record<string, unknown>>;
  export const Button: ComponentType<Record<string, unknown>>;
  export const FlatList: ComponentType<Record<string, unknown>>;
  export const SafeAreaView: ComponentType<Record<string, unknown>>;
  export const ActivityIndicator: ComponentType<Record<string, unknown>>;
  export const TouchableOpacity: ComponentType<Record<string, unknown>>;
  export const TouchableWithoutFeedback: ComponentType<Record<string, unknown>>;
  export const Modal: ComponentType<Record<string, unknown>>;
  export const ScrollView: ComponentType<Record<string, unknown>>;
  export const RefreshControl: ComponentType<Record<string, unknown>>;
  export const Switch: ComponentType<Record<string, unknown>>;
  export const Dimensions: { get: (dim: string) => { width: number; height: number } };
  export function useWindowDimensions(): { width: number; height: number; scale: number; fontScale: number };
  export const StyleSheet: { create: <T>(s: T) => T; hairlineWidth: number };
  export const Platform: {
    OS: 'ios' | 'android' | 'web' | 'windows' | 'macos' | 'native';
    select: <T>(defs: Record<string, T>) => T;
  };
  export const Linking: {
    openURL: (url: string) => Promise<unknown>;
    canOpenURL: (url: string) => Promise<boolean>;
  };
  export const Vibration: { vibrate: (pattern?: number | number[], repeat?: boolean) => void };
  export const AccessibilityInfo: {
    isReduceMotionEnabled: () => Promise<boolean>;
    addEventListener: (type: string, handler: (v: boolean) => void) => { remove: () => void };
    announceForAccessibility: (message: string) => void;
  };
  export const Alert: {
    alert: (
      title: string,
      message?: string,
      buttons?: { text: string; onPress?: () => void; style?: string }[],
    ) => void;
  };
}
declare module 'expo-status-bar' {
  import type { ComponentType } from 'react';
  export const StatusBar: ComponentType<{ style?: string }>;
}
declare module 'expo' {
  export function registerRootComponent(c: unknown): void;
}

declare const process: { env?: Record<string, string | undefined> };
