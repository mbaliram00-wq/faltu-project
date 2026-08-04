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
  id: 'supplier-app',
  title: 'Supplier App',
  platform: 'mobile',
  role: 'supplier',
  phase: 3,
  screens: SCREENS,
  capabilities: [
    "health",
    "inventory:get"
  ] as const,
  defaultApiBaseUrl: 'http://localhost:3000',
};
