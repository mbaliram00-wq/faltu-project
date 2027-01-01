/**
 * TabBar — Home · Discover · Cart · Orders · You
 * Route keys stay home/search/cart/orders/profile. Active destination uses the shared brand accent; service tints remain contextual.
 * ponytail: one server cart; "both" is reserved for a future dual-cart, never faked.
 */
import React from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  StyleSheet,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { elevation } from '../theme/elevation';
import { type CartKind } from './cartKind';
export type { CartKind } from './cartKind';

function CartGlyph({ kind, color }: { kind: CartKind; color: string }) {
  if (kind === 'both') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <MaterialCommunityIcons name="food-takeout-box" size={20} color={color} />
        <Feather name="shopping-bag" size={16} color={color}  importantForAccessibility="no" />
      </View>
    );
  }
  if (kind === 'food') {
    return <MaterialCommunityIcons name="food-takeout-box" size={22} color={color} />;
  }
  const name = kind === 'grocery' ? 'shopping-bag' : 'shopping-cart';
  return <Feather name={name} size={20} color={color}  importantForAccessibility="no" />;
}

function cartA11y(kind: CartKind, badge: number | undefined, t: (key: string) => string): string {
  const count = badge
    ? `, ${t(badge === 1 ? 'nav.oneItem' : 'nav.itemCount').replace('{count}', String(badge))}`
    : '';
  if (kind === 'food') return `${t('nav.foodCart')}${count}`;
  if (kind === 'grocery') return `${t('nav.groceryCart')}${count}`;
  if (kind === 'both') return `${t('nav.bothCarts')}${count}. ${t('nav.checkoutSeparate')}`;
  return `${t('nav.cart')}${count}`;
}

interface Tab {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  badge?: number;
}

interface TabBarProps {
  tabs: Tab[];
  activeTab: string;
  onTabPress: (key: string) => void;
  navigationLabel: string;
  translate: (key: string) => string;
  cartKind?: CartKind;
}

export const TAB_BAR_HEIGHT = 56;
export const TAB_BAR_FLOAT_GAP = 10;

export function TabBar({ tabs, activeTab, onTabPress, navigationLabel, translate, cartKind = 'empty' }: TabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const padBottom = Math.max(insets.bottom, 8);
  // ponytail: app.json softwareKeyboardLayoutMode=resize lifts this dock

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dock, { paddingBottom: padBottom }]}
    >
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
          },
          elevation(colors.shadow, 'raised'),
        ]}
        accessibilityRole="tablist"
        accessibilityLabel={navigationLabel}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const isCart = tab.key === 'cart';
          const color = isActive ? colors.accent : colors.textMuted;
          const a11y = isCart ? cartA11y(cartKind, tab.badge, translate) : tab.label;

          return (
            <TouchableOpacity
              key={tab.key}
              testID={`tab-${tab.key}`}
              style={styles.tab}
              activeOpacity={0.75}
              onPress={() => onTabPress(tab.key)}
              accessibilityRole="tab"
              accessibilityLabel={a11y}
              accessibilityState={{ selected: isActive }}
            >
              <View style={styles.iconWrap}>
                {isCart ? <CartGlyph kind={cartKind} color={color} /> : <Feather name={tab.icon} size={20} color={color}  importantForAccessibility="no" />}
                {tab.badge != null && tab.badge > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.danger }]}>
                    <Text style={[styles.badgeText, { color: colors.textOnError }]}>
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </Text>
                  </View>
                ) : null}
                {isActive ? (
                  <View
                    testID={`tab-active-indicator-${tab.key}`}
                    style={[styles.activeIndicator, { backgroundColor: colors.accent }]}
                  />
                ) : null}
              </View>
              <Text
                style={[type.caption, styles.label, { color }, isActive && styles.labelActive]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 0,
  },
  tabBar: {
    flexDirection: 'row',
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: TAB_BAR_HEIGHT,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MIN_TAP_TARGET,
    gap: 2,
    paddingVertical: 4,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 32,
    borderRadius: 16,
  },
  activeIndicator: {
    position: 'absolute',
    bottom: 0,
    width: 20,
    height: 3,
    borderRadius: 2,
  },
  label: { fontWeight: '500' },
  labelActive: { fontWeight: '700' },
  badge: {
    position: 'absolute',
    top: -4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
});
