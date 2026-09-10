/**
 * RootNavigator — bottom tab navigator (6 tabs).
 *
 * Navigation: react-navigation native with custom TabBar.
 * TabBar is rendered below the hidden native tab bar.
 * Each tab press calls navigation.navigate() to update the nav state.
 */
import React, { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import {
  NavigationContainer,
  useNavigation,
  useNavigationState,
  type NavigationState,
} from '@react-navigation/native';
import { DeepLinkProvider } from '../state/DeepLinkProvider';
import { NotificationProvider } from '../state/NotificationProvider';
import { OrdersProvider } from '../state/OrdersContext';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { TabBar } from './TabBar';
import { useInbox } from '../state/InboxProvider';
import { logEvent } from '../observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/i;

import { HomeScreen } from '../screens/HomeScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { CartScreen } from '../screens/CartScreen';
import { OrdersScreen } from '../screens/OrdersScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { RestaurantDetailScreen } from '../screens/RestaurantDetailScreen';
import { CategoryGridScreen } from '../screens/CategoryGridScreen';
import { ProductDetailScreen } from '../screens/ProductDetailScreen';
import { AddressPickerScreen } from '../screens/AddressPickerScreen';
import { OrderDetailScreen } from '../screens/OrderDetailScreen';
import { AuthScreen } from '../screens/AuthScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { useSecureAuth } from '../state/SecureAuthProvider';

const Tab = createBottomTabNavigator();

const TABS = [
  { key: 'home', label: 'Home', icon: 'home' as const },
  { key: 'search', label: 'Search', icon: 'search' as const },
  { key: 'cart', label: 'Cart', icon: 'shopping-cart' as const },
  { key: 'orders', label: 'Orders', icon: 'package' as const },
  { key: 'profile', label: 'Profile', icon: 'user' as const },
  { key: 'settings', label: 'Settings', icon: 'settings' as const },
];

function getActiveRouteName(state: NavigationState): string {
  const route = state.routes[state.index];
  return route.state ? getActiveRouteName(route.state as NavigationState) : route.name;
}

export function RootNavigator({ cartCount = 0 }: { cartCount?: number }) {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { unreadCount } = useInbox();
  const { token, loading: authLoading } = useSecureAuth();
  // Task 7: read active route from navigation state
  const activeRouteName = useNavigationState((s) => s ? getActiveRouteName(s) : 'home');

  const tabsWithBadges = useMemo(() => TABS.map((t) => ({
    ...t,
    badge:
      t.key === 'cart'
        ? cartCount > 0 ? cartCount : undefined
        : t.key === 'orders'
        ? unreadCount > 0 ? unreadCount : undefined
        : undefined,
  })), [cartCount, unreadCount]);

  // Task 6: screen view tracking
  const handleStateChange = useCallback((state: NavigationState | undefined) => {
    if (state) logEvent('screen.view', { screen: getActiveRouteName(state) });
  }, []);

  if (authLoading) return null;

  if (!token) {
    return (
      <NavigationContainer>
        <AuthScreen />
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer onStateChange={handleStateChange}>
      <DeepLinkProvider>
        <NotificationProvider>
          <OrdersProvider>
            <Tab.Navigator
              screenOptions={{
                headerShown: false,
                tabBarStyle: { display: 'none' },
                tabBarActiveTintColor: colors.accent,
                tabBarInactiveTintColor: colors.textMuted,
              }}
            >
              <Tab.Screen
                name="home"
                options={{ tabBarButton: () => null }}
              >
                {() => <HomeScreen />}
              </Tab.Screen>
              <Tab.Screen name="search" component={SearchScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="cart" component={CartScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="orders" component={OrdersScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="profile" component={ProfileScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="settings" component={SettingsScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="restaurant" component={RestaurantDetailScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="categories" component={CategoryGridScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="productDetail" component={ProductDetailScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="addressPicker" component={AddressPickerScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="orderDetail" component={OrderDetailScreen} options={{ tabBarButton: () => null }} />
              <Tab.Screen name="notifications" component={NotificationsScreen} options={{ tabBarButton: () => null }} />
            </Tab.Navigator>

            <TabBar
              tabs={tabsWithBadges}
              activeTab={activeRouteName}
              onTabPress={(key) => { navigation.navigate(key as never); }}
            />
          </OrdersProvider>
        </NotificationProvider>
      </DeepLinkProvider>
    </NavigationContainer>
  );
}
