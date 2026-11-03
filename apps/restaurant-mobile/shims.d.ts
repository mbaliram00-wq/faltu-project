declare module 'expo-status-bar' {
  import type { ComponentType } from 'react';
  export const StatusBar: ComponentType<{ style?: string }>;
}
declare const process: { env?: Record<string, string | undefined> };
