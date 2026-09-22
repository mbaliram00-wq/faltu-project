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
  export const ScrollView: ComponentType<Record<string, unknown>>;
  export const StyleSheet: { create: <T>(s: T) => T; hairlineWidth: number };
  export const RefreshControl: ComponentType<Record<string, unknown>>;
  export const useWindowDimensions: () => { width: number; height: number };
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
declare module 'expo-location' {
  export const Accuracy: { Balanced: number };
  export function requestForegroundPermissionsAsync(): Promise<{ status: string }>;
  export function getCurrentPositionAsync(opts?: {
    accuracy?: number;
  }): Promise<{ coords: { latitude: number; longitude: number } }>;
}

declare const process: { env?: Record<string, string | undefined> };

declare const localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};
