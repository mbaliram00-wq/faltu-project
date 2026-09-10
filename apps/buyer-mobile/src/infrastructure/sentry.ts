/**
 * Sentry crash reporting (P3-07).
 * Init on app boot; no-op when SENTRY_DSN not set.
 */
import * as Sentry from '@sentry/react-native';

let initialized = false;

export function initSentry(dsn?: string) {
  if (initialized || !dsn) return;
  Sentry.init({
    dsn,
    enabled: __DEV__ === false,
    tracesSampleRate: 0.2,
    environment: __DEV__ ? 'development' : 'production',
  });
  initialized = true;
}

export { Sentry };
