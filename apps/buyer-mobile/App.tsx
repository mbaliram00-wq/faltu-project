/**
 * Faltu Buyer Mobile.
 * SafeAreaProvider + ThemeProvider + AuthProvider + SecureAuthProvider + CartProvider + ToastProvider + InboxProvider + FavoritesProvider + SearchProvider + Navigation.
 *
 * **Status:** Implemented (P0)
 */
import React, { useEffect, useRef, useState } from 'react';
import { LogBox, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider } from './src/theme/ThemeProvider';
import { LocaleProvider } from './src/i18n/LocaleProvider';
import { AuthProvider } from './src/hooks/useAuth';
import { RootNavigator } from './src/nav/RootNavigator';
import { ToastContainer } from './src/components/ToastContainer';
import { NetworkBanner, useNetworkStatus } from './src/components/NetworkBanner';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { CartProvider, useCart } from './src/state/CartProvider';
import { useTheme } from './src/theme/ThemeProvider';
import { ToastProvider } from './src/state/ToastProvider';
import { InboxProvider } from './src/state/InboxProvider';
import { SearchProvider } from './src/state/SearchContext';
import { FavoritesProvider } from './src/state/FavoritesContext';
import { SecureAuthProvider } from './src/state/SecureAuthProvider';
import { ConfigProvider } from './src/state/ConfigProvider';
import { HomeProvider } from './src/state/HomeContext';
import { CatalogProvider } from './src/state/CatalogContext';
import { LocationProvider } from './src/state/LocationContext';
import { ServiceProvider } from './src/state/ServiceContext';
import { logEvent } from './src/observability/logger';
import { initSentry } from './src/infrastructure/sentry';
import { initBiometric } from './src/infrastructure/biometric';

// P3-07: Sentry crash reporting — init at import time (no-op when DSN not set)
initSentry(process.env.EXPO_PUBLIC_SENTRY_DSN);

// Dev quality of life: warnings still reach the console, but the LogBox banner
// must not cover the tab bar (it blocks taps and screenshots).
LogBox.ignoreAllLogs(true);

// PG-40: module-level start time for startup SLO — captured at import
const _appStartTime = Date.now();

function AppShell() {
  const [networkRetryToken, setNetworkRetryToken] = useState(0);
  const networkState = useNetworkStatus(networkRetryToken);
  const { cartCount } = useCart();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const startupLoggedRef = useRef(false);

  // PG-22/35: measure cold-start time — fire exactly once via ref guard
  // ponytail: Date.now() over performance.now() for RN compat
  useEffect(() => {
    if (startupLoggedRef.current) return;
    startupLoggedRef.current = true;
    const durationMs = Date.now() - _appStartTime;
    logEvent('app.startup_time', { durationMs });
    // P3-05: init biometric support (no-op when hardware unavailable)
    void initBiometric();
  }, []);

  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <NetworkBanner state={networkState} onRetry={() => setNetworkRetryToken((current) => current + 1)} />
      {/* ponytail: HomeContext used to wrap only the Home stack, but OrdersScreen
          and SearchScreen call useHome() from their own stacks — that threw
          "useHome must be used inside HomeProvider" and crashed both tabs on
          open. Provider now wraps the whole navigator; serviceMode/recentOrders
          still persist across tab switches because tabs keep their screens mounted. */}
      <HomeProvider>
        <RootNavigator cartCount={cartCount} />
      </HomeProvider>
      <ToastContainer />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LocaleProvider>
        <AuthProvider>
          <SecureAuthProvider>
            <ConfigProvider>
              <CartProvider>
                <ToastProvider>
                  <InboxProvider>
                    <FavoritesProvider>
                        <LocationProvider>
                          <CatalogProvider>
                          <ServiceProvider>
                          <SearchProvider>
                            <ErrorBoundary>
                              <AppShell />
                            </ErrorBoundary>
                          </SearchProvider>
                          </ServiceProvider>
                          </CatalogProvider>
                        </LocationProvider>
                    </FavoritesProvider>
                  </InboxProvider>
                </ToastProvider>
              </CartProvider>
            </ConfigProvider>
          </SecureAuthProvider>
        </AuthProvider>
        </LocaleProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
