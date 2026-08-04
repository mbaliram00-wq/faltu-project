import type { ScreenId } from './screens.js';
import { SCREENS } from './screens.js';

export type AppPlatform = 'mobile' | 'web';

export interface AppConfig {
  id: string;
  title: string;
  platform: AppPlatform;
  role: string;
  phase: number;
  screens: readonly ScreenId[];
  capabilities: readonly string[];
  /** Stage 1 monolith base URL */
  defaultApiBaseUrl: string;
}

export const APP_CONFIG: AppConfig = {
  id: 'admin-app',
  title: 'Admin App',
  platform: 'web',
  role: 'admin',
  phase: 2,
  screens: SCREENS,
  capabilities: [
    "orders:list",
    "orders:get",
    "orders:transition",
    "payments:get",
    "inventory:get"
  ] as const,
  defaultApiBaseUrl: 'http://localhost:3000',
};
