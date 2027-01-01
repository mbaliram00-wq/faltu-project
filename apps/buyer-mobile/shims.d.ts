declare module 'react-native' {
  import type { ComponentType, ReactNode } from 'react';
  export const View: ComponentType<Record<string, unknown>>;
  export type ViewStyle = { width?: number | string; height?: number | string; [key: string]: unknown };
  export const Image: ComponentType<Record<string, unknown>>;
  export const Text: ComponentType<Record<string, unknown>>;
  export const TextInput: ComponentType<Record<string, unknown>>;
  export const Button: ComponentType<Record<string, unknown>>;
  export const FlatList: ComponentType<Record<string, unknown>>;
  export const SectionList: ComponentType<Record<string, unknown>>;
  export const Share: {
    share: (options: { message: string; url?: string; title?: string }) => Promise<unknown>;
  };
  export const SafeAreaView: ComponentType<Record<string, unknown>>;
  export const ActivityIndicator: ComponentType<Record<string, unknown>>;
  export const ScrollView: ComponentType<Record<string, unknown>>;
  export const TouchableOpacity: ComponentType<Record<string, unknown>>;
  export const TouchableWithoutFeedback: ComponentType<Record<string, unknown>>;
  export const Modal: ComponentType<Record<string, unknown>>;
  export const Animated: {
    Value: new (v: number) => { interpolate: (o: Record<string, unknown>) => number };
    View: ComponentType<Record<string, unknown>>;
    loop: (anim: unknown) => { start: () => void; stop: () => void };
    sequence: (anims: unknown[]) => unknown;
    timing: (val: unknown, opts: Record<string, unknown>) => unknown;
    spring: (val: unknown, opts: Record<string, unknown>) => unknown;
  };
  export const Dimensions: { get: (dim: string) => { width: number; height: number } };
  export const StyleSheet: {
    create: <T>(s: T) => T;
    hairlineWidth: number;
    absoluteFill: Record<string, unknown>;
  };
  export const RefreshControl: ComponentType<Record<string, unknown>>;
  export const AppState: {
    currentState: string;
    addEventListener: (
      type: 'change',
      handler: (state: string) => void,
    ) => { remove: () => void };
  };
  export const LogBox: { ignoreAllLogs: (value?: boolean) => void };
  export const AccessibilityInfo: {
    isReduceMotionEnabled: () => Promise<boolean>;
    setAccessibilityFocus?: (reactTag: number) => void;
    addEventListener?: (
      eventName: string,
      handler: (value: boolean) => void,
    ) => { remove: () => void };
  };
  export function findNodeHandle(componentOrHandle: unknown): number | null;
  export const Linking: {
    openURL: (url: string) => Promise<unknown>;
    openSettings: () => Promise<void>;
  };
  export const useWindowDimensions: () => { width: number; height: number; fontScale: number };
  export const KeyboardAvoidingView: ComponentType<Record<string, unknown>>;
  export const Platform: { OS: 'ios' | 'android' | 'web' | 'windows' | 'macos' | 'native'; select: <T>(defs: Record<string, T>) => T };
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
  export const Accuracy: { Balanced: number; High: number };
  export function requestForegroundPermissionsAsync(): Promise<{ status: string }>;
  export function getForegroundPermissionsAsync(): Promise<{ status: string }>;
  export function getCurrentPositionAsync(opts?: {
    accuracy?: number;
  }): Promise<{ coords: { latitude: number; longitude: number } }>;
  export function getLastKnownPositionAsync(): Promise<{ coords: { latitude: number; longitude: number } } | null>;
}

declare const process: { env: Record<string, string | undefined> };

declare module 'react-native-razorpay' {
  export interface RazorpayOptions {
    key: string;
    amount: number;
    currency: string;
    name?: string;
    description?: string;
    order_id: string;
    prefill?: { email?: string; contact?: string; name?: string };
    theme?: { color?: string };
  }
  export interface RazorpaySuccess {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  }
  const RazorpayCheckout: {
    open: (options: RazorpayOptions) => Promise<RazorpaySuccess>;
  };
  export default RazorpayCheckout;
}
