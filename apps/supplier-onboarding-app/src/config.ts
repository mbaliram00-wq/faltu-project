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
  id: 'supplier-onboarding-app',
  title: 'Supplier Onboarding App',
  platform: 'mobile',
  role: 'supplier_applicant',
  phase: 3,
  screens: SCREENS,
  capabilities: [
    "health"
  ] as const,
  defaultApiBaseUrl: 'http://localhost:3000',
};
