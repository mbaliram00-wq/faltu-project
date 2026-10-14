import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import {
  NavigationContainer,
  type NavigationContainerRef,
  type NavigationState,
} from '@react-navigation/native';
import { DeepLinkProvider } from '../state/DeepLinkProvider';
import { NotificationProvider } from '../state/NotificationProvider';
import { OrdersProvider } from '../state/OrdersContext';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useTheme } from '../theme/ThemeProvider';
import { TabBar } from './TabBar';
import { logEvent } from '../observability/logger';
import { AuthScreen } from '../screens/AuthScreen';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { HomeStack, SearchStack, CartStack, OrdersStack, ProfileStack } from './stacks';
import { useService } from '../state/ServiceContext';
import { useCatalog } from '../state/CatalogContext';
import { useCart } from '../state/CartProvider';
import { inferCartKind } from './cartKind';

const Tab = createBottomTabNavigator();

const TABS = [
  { key: 'home', label: 'Home', icon: 'home' as const },
  { key: 'search', label: 'Discover', icon: 'search' as const },
  { key: 'cart', label: 'Cart', icon: 'shopping-cart' as const },
  { key: 'orders', label: 'Orders', icon: 'clipboard' as const },
  { key: 'profile', label: 'You', icon: 'user' as const },
];

const TAB_KEYS = new Set(TABS.map((t) => t.key));

function getTabRouteName(state: NavigationState): string {
  return state.routes[state.index]?.name ?? 'home';
}

function getLeafRouteName(state: NavigationState): string {
  const route = state.routes[state.index];
  return route.state ? getLeafRouteName(route.state as NavigationState) : route.name;
}

export function RootNavigator({ cartCount = 0 }: { cartCount?: number }) {
  const { colors } = useTheme();
  const { config } = useService();
  const { stores } = useCatalog();
  const { cart } = useCart();
  const { token, loading: authLoading } = useSecureAuth();
  const navRef = useRef<NavigationContainerRef<Record<string, object | undefined>>>(null);
  const [tabRouteName, setTabRouteName] = useState('home');
  const [leafRouteName, setLeafRouteName] = useState('homeMain');

  const tabsWithBadges = useMemo(
    () => TABS.map((t) => ({
      ...t,
      badge: t.key === 'cart' && cartCount > 0 ? cartCount : undefined,
    })),
    [cartCount],
  );
  const cartKind = useMemo(() => {
    const store = stores.find((s: { id: string; cuisine?: string | null }) => String(s.id) === String(cart?.storeId));
    return inferCartKind(cartCount, store?.cuisine);
  }, [cartCount, cart?.storeId, stores]);

  const handleStateChange = useCallback((state: NavigationState | undefined) => {
    if (!state) return;
    setTabRouteName(getTabRouteName(state));
    setLeafRouteName(getLeafRouteName(state));
    logEvent('screen.view', { screen: getLeafRouteName(state) });
  }, []);

  const showTabBar = TAB_KEYS.has(tabRouteName) && (
    leafRouteName === tabRouteName
    || leafRouteName.endsWith('Main')
    || leafRouteName === 'homeMain'
    || leafRouteName === 'searchMain'
    || leafRouteName === 'ordersMain'
    || leafRouteName === 'profileMain'
    || leafRouteName === 'cart'
    || leafRouteName === 'cartMain'
  );

  if (authLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Loading">
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const signedIn = Boolean(token);

  return (
    <NavigationContainer ref={navRef} onStateChange={handleStateChange}>
      <DeepLinkProvider>
        <NotificationProvider>
          <OrdersProvider>
            <View style={{ flex: 1 }}>
              <Tab.Navigator
                screenOptions={{
                  headerShown: false,
                  tabBarStyle: { display: 'none' },
                  tabBarActiveTintColor: colors.accent,
                  tabBarInactiveTintColor: colors.textMuted,
                }}
              >
                <Tab.Screen name="home" component={HomeStack} options={{ tabBarButton: () => null }} />
                <Tab.Screen name="search" component={SearchStack} options={{ tabBarButton: () => null }} />
                <Tab.Screen name="cart" component={CartStack} options={{ tabBarButton: () => null }} />
                <Tab.Screen name="orders" component={signedIn ? OrdersStack : AuthScreen} options={{ tabBarButton: () => null }} />
                <Tab.Screen name="profile" component={signedIn ? ProfileStack : AuthScreen} options={{ tabBarButton: () => null }} />
              </Tab.Navigator>
              {showTabBar ? (
                <TabBar
                  tabs={tabsWithBadges}
                  activeTab={tabRouteName}
                  accent={config.tint}
                  accentSoft={config.tintSoft}
                  cartKind={cartKind}
                  onTabPress={(key) => {
                    navRef.current?.navigate(key);
                  }}
                />
              ) : null}
            </View>
          </OrdersProvider>
        </NotificationProvider>
      </DeepLinkProvider>
    </NavigationContainer>
  );
}
