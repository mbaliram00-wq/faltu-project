declare module 'expo-status-bar' {
  import type { ComponentType } from 'react';
  export const StatusBar: ComponentType<{ style?: string }>;
}
declare module 'expo' {
  export function registerRootComponent(c: unknown): void;
}

declare const process: { env?: Record<string, string | undefined> };
