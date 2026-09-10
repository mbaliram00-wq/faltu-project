declare module 'react-native' {
  import type { ComponentType, ReactNode } from 'react';
  export const View: ComponentType<Record<string, unknown>>;
  export const Text: ComponentType<Record<string, unknown>>;
  export const TextInput: ComponentType<Record<string, unknown>>;
  export const Button: ComponentType<Record<string, unknown>>;
  export const FlatList: ComponentType<Record<string, unknown>>;
  export const SafeAreaView: ComponentType<Record<string, unknown>>;
  export const ActivityIndicator: ComponentType<Record<string, unknown>>;
  export const ScrollView: ComponentType<Record<string, unknown>>;
  export const RefreshControl: ComponentType<Record<string, unknown>>;
  export const Alert: { alert: (title: string, msg?: string, btns?: Array<{ text: string; style?: string }>) => void };
  export const TouchableOpacity: ComponentType<Record<string, unknown>>;
  export const StyleSheet: { create: <T>(s: T) => T; hairlineWidth: number };
}
declare module 'react-native-safe-area-context' {
  import type { ComponentType, ReactNode } from 'react';
  export const SafeAreaView: ComponentType<{ style?: Record<string, unknown>; children?: ReactNode }>;
}
declare module 'expo-status-bar' {
  import type { ComponentType } from 'react';
  export const StatusBar: ComponentType<{ style?: string }>;
}
declare module 'expo' {
  export function registerRootComponent(c: unknown): void;
}
declare module '@expo/vector-icons' {
  import type { ComponentType } from 'react';
  export const Feather: ComponentType<{ name: string; size?: number; color?: string }> & { glyphMap: Record<string, unknown> };
}

declare const process: { env?: Record<string, string | undefined> };
