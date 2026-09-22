/**
 * Faltu Rider — operational shell.
 * Tabs: Home · Offers · Deliver · Earnings · Inbox · Profile
 * Run: pnpm --filter @faltu/delivery-mobile start
 */
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import type { NotificationRoute } from '@faltu/delivery-app';
import { useAppTheme } from './src/theme';
import { useRiderData } from './src/useRiderData';
import { Spinner } from './src/ui';
import {
  ActiveDeliveryScreen,
  AuthGate,
  EarningsScreen,
  HomeScreen,
  InboxScreen,
  OffersScreen,
  ProfileScreen,
} from './src/screens';

type Tab = 'home' | 'offers' | 'deliver' | 'earnings' | 'inbox' | 'profile';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'offers', label: 'Offers', icon: 'bell' },
  { key: 'deliver', label: 'Deliver', icon: 'navigation' },
  { key: 'earnings', label: 'Earnings', icon: 'dollar-sign' },
  { key: 'inbox', label: 'Inbox', icon: 'inbox' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

export default function App() {
  const t = useAppTheme();
  const data = useRiderData();
  const [tab, setTab] = useState<Tab>('home');
  const { height } = useWindowDimensions();

  if (!data.authed) {
    // A stored token is being validated — show that instead of flashing the
    // sign-in form at a rider who is already signed in.
    if (data.booting && data.token) {
      return (
        <SafeAreaProvider>
          <SafeAreaView>
            <StatusBar style="light" />
            <View
              style={{
                flex: 1,
                minHeight: height,
                backgroundColor: t.colors.bg,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
              }}
            >
              <Spinner />
              <Text style={{ color: t.colors.textMuted, fontSize: 13 }}>Loading your shift…</Text>
            </View>
          </SafeAreaView>
        </SafeAreaProvider>
      );
    }
    return (
      <SafeAreaProvider>
        <SafeAreaView>
          <StatusBar style="light" />
          <View style={{ flex: 1, minHeight: height, backgroundColor: t.colors.bg }}>
            <AuthGate data={data} />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const onRoute = (route: NotificationRoute) => {
    if (route.orderId) data.selectOrder(route.orderId);
    if (route.screen === 'ActiveDelivery') setTab('deliver');
    else if (route.screen === 'Offers') setTab('offers');
    else if (route.screen === 'Earnings') setTab('earnings');
    else if (route.screen === 'Inbox') setTab('inbox');
    else setTab('home');
  };

  const content = () => {
    switch (tab) {
      case 'offers':
        return <OffersScreen data={data} />;
      case 'deliver':
        return <ActiveDeliveryScreen data={data} onNavigate={setTab} />;
      case 'earnings':
        return <EarningsScreen data={data} />;
      case 'inbox':
        return <InboxScreen data={data} onRoute={onRoute} />;
      case 'profile':
        return <ProfileScreen data={data} />;
      case 'home':
      default:
        return <HomeScreen data={data} onNavigate={setTab} />;
    }
  };

  const badgeFor = (key: Tab): number | undefined => {
    if (key === 'offers' && data.offers.length > 0) return data.offers.length;
    if (key === 'deliver' && data.activeOrder) return 1;
    if (key === 'inbox' && data.unreadCount > 0) return data.unreadCount;
    return undefined;
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView>
        <StatusBar style="light" />
        <View style={{ flex: 1, minHeight: height, backgroundColor: t.colors.bg }}>
          <View style={{ flex: 1 }}>{content()}</View>
          <View
            accessibilityRole="tablist"
            style={{
              flexDirection: 'row',
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: t.colors.border,
              backgroundColor: t.colors.surface,
              minHeight: 56,
            }}
          >
            {TABS.map((item) => {
              const selected = tab === item.key;
              const badge = badgeFor(item.key);
              return (
                <TouchableOpacity
                  key={item.key}
                  onPress={() => setTab(item.key)}
                  activeOpacity={0.75}
                  accessibilityRole="tab"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected }}
                  style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}
                >
                  <Feather name={item.icon} size={20} color={selected ? t.colors.accent : t.colors.textMuted} />
                  <Text style={{ fontSize: 10, color: selected ? t.colors.accent : t.colors.textMuted }}>
                    {item.label}
                  </Text>
                  {badge ? (
                    <Text
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: '22%',
                        minWidth: 16,
                        height: 16,
                        borderRadius: 8,
                        backgroundColor: t.colors.danger,
                        color: '#fff',
                        fontSize: 9,
                        fontWeight: '700',
                        textAlign: 'center',
                        lineHeight: 16,
                        paddingHorizontal: 4,
                        overflow: 'hidden',
                      }}
                    >
                      {badge}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
