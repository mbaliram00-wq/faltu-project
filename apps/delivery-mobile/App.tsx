/**
 * Faltu Rider — operational shell.
 *
 * Four tabs, not six: Home (the cockpit), Offers, Earnings, Profile. The two
 * contextual surfaces live outside the tab bar because they are empty most of
 * the day — the active delivery opens from the Home hero, the inbox from the
 * header bell. A tab that is empty 70% of a shift is dead weight.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, LogBox, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { chromeCollapsed, type NotificationRoute } from '@faltu/delivery-app';
import { AMBIENT, GLASS, MOTION, TAB_BAR_HEIGHT, TYPE, useAppTheme } from './src/theme';
import { useRiderData } from './src/useRiderData';
import { ChromeScrollContext, Glass, Sheet, Spinner, useGlassA11y } from './src/ui';

/**
 * Ambient backdrop for the glass to refract. Two soft color fields over a
 * near-black gradient — barely visible alone, but they give every glass
 * surface something to pick up.
 */
function AmbientBackground() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[AMBIENT.top, AMBIENT.mid, AMBIENT.bottom]}
        style={StyleSheet.absoluteFill}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
      />
      {/* Colour fields are baked into the base gradient's stops — overlay
          gradients kept showing their bounding box on Android. Teal first:
          it is the accent identity, and the glass must pick it up. */}
      <LinearGradient
        colors={[AMBIENT.top, AMBIENT.glowA, AMBIENT.mid, AMBIENT.glowB, AMBIENT.mid, AMBIENT.glowC, AMBIENT.bottom]}
        locations={[0, 0.16, 0.38, 0.55, 0.72, 0.88, 1]}
        style={StyleSheet.absoluteFill}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
      />
    </View>
  );
}
import {
  ActiveDeliveryScreen,
  AuthGate,
  EarningsScreen,
  HomeScreen,
  InboxScreen,
  OffersScreen,
  ProfileScreen,
  SupportScreen,
} from './src/screens';

// Legacy architecture is a deliberate SDK 54 choice (the new arch crashed on a
// core TurboModule). The deprecation toast otherwise parks over the tab bar.
LogBox.ignoreLogs(['The app is running using the Legacy Architecture']);

type Tab = 'home' | 'offers' | 'earnings' | 'profile';
/** Contextual full-screen surfaces pushed over the tabs. */
type Overlay = 'deliver' | 'inbox' | 'support' | null;

const TABS: { key: Tab; labelKey: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'home', labelKey: 'tab.home', icon: 'home' },
  { key: 'offers', labelKey: 'tab.offers', icon: 'zap' },
  { key: 'earnings', labelKey: 'tab.earnings', icon: 'dollar-sign' },
  { key: 'profile', labelKey: 'tab.profile', icon: 'user' },
];

export default function App() {
  const t = useAppTheme();
  const data = useRiderData();
  const { reduceMotion } = useGlassA11y();
  const [tab, setTab] = useState<Tab>('home');
  const [overlay, setOverlay] = useState<Overlay>(null);

  // Scroll-driven chrome: the tab bar compresses as the rider scrolls down and
  // restores on the first upward flick (Apple's tab-bar behavior).
  const scrollY = useRef(new Animated.Value(0)).current;
  const collapse = useRef(new Animated.Value(0)).current;
  const [collapsed, setCollapsed] = useState(false);
  const lastScrollY = useRef(0);
  useEffect(() => {
    if (reduceMotion) {
      // Never leave the bar compressed when motion is off — RM resolves async,
      // so a scroll during the first tick could have collapsed it already.
      setCollapsed(false);
      return;
    }
    const id = scrollY.addListener(({ value }) => {
      setCollapsed((was) => chromeCollapsed(value, lastScrollY.current, was));
      lastScrollY.current = value;
    });
    return () => scrollY.removeListener(id);
  }, [scrollY, reduceMotion]);

  // A new tab renders at offset 0; the shared scroll value must follow, or the
  // bar stays collapsed and the top edge fade stays lit until the first scroll.
  useEffect(() => {
    scrollY.setValue(0);
    lastScrollY.current = 0;
    setCollapsed(false);
  }, [tab, overlay, scrollY]);
  useEffect(() => {
    Animated.timing(collapse, {
      toValue: collapsed ? 1 : 0,
      duration: MOTION.chrome,
      useNativeDriver: false,
    }).start();
  }, [collapse, collapsed]);
  const barHeight = collapse.interpolate({
    inputRange: [0, 1],
    outputRange: [TAB_BAR_HEIGHT, TAB_BAR_HEIGHT - 10],
  });
  const barLabelOpacity = collapse.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  // Hooks must run on every render — keep both effects ABOVE the auth early
  // returns or the sign-in screen renders fewer hooks than the shell.
  //
  // Accepting an offer (or a notification deep-link) selects the order — take
  // the rider straight to the delivery instead of making them hunt for it.
  useEffect(() => {
    if (data.selectedOrderId && data.activeOrder) setOverlay('deliver');
    // Depends on the order *id*, not the object: reloads rebuild activeOrder
    // with the same identity and would re-open a sheet the rider dismissed.
  }, [data.selectedOrderId, data.activeOrder?.id]);

  // Android hardware back closes the pushed surface first, then falls through.
  useEffect(() => {
    if (!overlay) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOverlay(null);
      return true;
    });
    return () => sub.remove();
  }, [overlay]);

  // Load support cases when the support overlay opens.
  useEffect(() => {
    if (overlay === 'support') void data.refreshSupportCases();
  }, [overlay, data.refreshSupportCases]);

  // An offer lives for 30 seconds and its countdown is purely visual. A rider
  // using a screen reader would otherwise never learn one arrived.
  const announcedOffers = useRef(0);
  useEffect(() => {
    if (data.offers.length > announcedOffers.current) {
      AccessibilityInfo.announceForAccessibility(
        data.t('offers.newAnnouncement', { count: data.offers.length }),
      );
    }
    announcedOffers.current = data.offers.length;
  }, [data.offers.length, data.t]);

  if (!data.authed) {
    // A stored token is being validated — show that instead of flashing the
    // sign-in form at a rider who is already signed in.
    if (data.booting && data.token) {
      return (
        <SafeAreaProvider>
          <View style={{ flex: 1, backgroundColor: AMBIENT.top }}>
            <StatusBar style="light" />
            <AmbientBackground />
            <SafeAreaView style={{ flex: 1 }}>
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                <Spinner />
                <Text style={{ color: t.colors.textMuted, fontSize: 13 }}>{data.t('app.loading')}</Text>
              </View>
            </SafeAreaView>
          </View>
        </SafeAreaProvider>
      );
    }
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, backgroundColor: AMBIENT.top }}>
          <StatusBar style="light" />
          <AmbientBackground />
          <SafeAreaView style={{ flex: 1 }}>
            <AuthGate data={data} />
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    );
  }

  const onRoute = (route: NotificationRoute) => {
    if (route.orderId) data.selectOrder(route.orderId);
    if (route.screen === 'ActiveDelivery') setOverlay('deliver');
    else if (route.screen === 'Offers') setTab('offers');
    else if (route.screen === 'Earnings') setTab('earnings');
    else if (route.screen === 'Inbox') setOverlay('inbox');
    else setTab('home');
  };

  const content = () => {
    switch (tab) {
      case 'offers':
        return <OffersScreen data={data} />;
      case 'earnings':
        return <EarningsScreen data={data} />;
      case 'profile':
        return (
          <ProfileScreen
            data={data}
            onOpenSupport={() => setOverlay('support')}
            onNavigate={setTab}
          />
        );
      case 'home':
      default:
        return (
          <HomeScreen
            data={data}
            onNavigate={setTab}
            onOpenDelivery={() => setOverlay('deliver')}
            onOpenInbox={() => setOverlay('inbox')}
          />
        );
    }
  };

  const badgeFor = (key: Tab): number | undefined => {
    if (key === 'offers' && data.offers.length > 0) return data.offers.length;
    return undefined;
  };

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: AMBIENT.top }}>
        <StatusBar style="light" />
        <AmbientBackground />
        <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          {overlay === 'deliver' ? (
            <Sheet key="deliver">
              <ActiveDeliveryScreen
                data={data}
                onNavigate={(next) => {
                  setOverlay(null);
                  setTab(next);
                }}
                onBack={() => setOverlay(null)}
              />
            </Sheet>
          ) : overlay === 'inbox' ? (
            <Sheet key="inbox">
              <InboxScreen data={data} onRoute={onRoute} onBack={() => setOverlay(null)} />
            </Sheet>
          ) : overlay === 'support' ? (
            <Sheet key="support">
              <SupportScreen data={data} onBack={() => setOverlay(null)} />
            </Sheet>
          ) : (
            <>
              <ChromeScrollContext.Provider value={scrollY}>
                <View style={{ flex: 1 }}>{content()}</View>
              </ChromeScrollContext.Provider>
              {/* Floating glass tab bar — the chrome refracts, the content
                  scrolls underneath it. Height follows the scroll direction. */}
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 12,
                  right: 12,
                  bottom: 10,
                  height: barHeight,
                }}
              >
              <Glass
                radius={TAB_BAR_HEIGHT / 2}
                intensity={GLASS.chromeIntensity}
                shadow
                style={{ flex: 1 }}
              >
              {/* The bar's height lives on the row: it is what the blurred
                  surface sizes to, and it animates with the collapse. */}
              <Animated.View
                accessibilityRole="tablist"
                style={{
                  flexDirection: 'row',
                  height: barHeight,
                }}
              >
                {TABS.map((item) => {
                  const selected = tab === item.key;
                  const badge = badgeFor(item.key);
                  const label = data.t(item.labelKey);
                  return (
                    <TouchableOpacity
                      key={item.key}
                      onPress={() => {
                        setOverlay(null);
                        setTab(item.key);
                      }}
                      activeOpacity={0.85}
                      accessibilityRole="tab"
                      accessibilityLabel={label}
                      accessibilityState={{ selected }}
                      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }}
                    >
                      <View>
                        {/* Selection pill — Liquid Glass marks the active tab
                            with a tinted capsule, not just a colour swap. */}
                        {selected ? (
                          <View
                            pointerEvents="none"
                            style={{
                              position: 'absolute',
                              top: -5,
                              left: -14,
                              right: -14,
                              bottom: -3,
                              borderRadius: 16,
                              backgroundColor: 'rgba(45, 212, 191, 0.16)',
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: 'rgba(94, 234, 212, 0.28)',
                            }}
                          />
                        ) : null}
                        <Feather
                          name={item.icon}
                          size={22}
                          color={selected ? t.colors.accent : t.colors.textMuted}
                        />
                        {badge ? (
                          <View
                            style={{
                              position: 'absolute',
                              top: -6,
                              right: -10,
                              minWidth: 16,
                              height: 16,
                              borderRadius: 8,
                              paddingHorizontal: 4,
                              backgroundColor: t.colors.danger,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {/* bg-on-danger keeps 4.5:1; white on #f87171 does not. */}
                            <Text style={{ color: t.colors.bg, fontSize: 9, fontWeight: '800' }}>{badge}</Text>
                          </View>
                        ) : null}
                      </View>
                      {/* Label fades out as the bar compresses. */}
                      <Animated.View style={{ opacity: barLabelOpacity }}>
                        <Text
                          style={{
                            fontSize: TYPE.tab,
                            fontWeight: selected ? '800' : '600',
                            color: selected ? t.colors.accent : t.colors.textMuted,
                          }}
                        >
                          {label}
                        </Text>
                      </Animated.View>
                     </TouchableOpacity>
                   );
                 })}
               </Animated.View>
               </Glass>
              </Animated.View>
            </>
          )}
        </View>
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}
