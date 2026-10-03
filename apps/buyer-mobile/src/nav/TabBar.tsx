/**
 * TabBar — Home · Discover · Cart · Orders · You
 * Route keys stay home/search/cart/orders/profile. Service tint from SoT.
 * ponytail: one server cart; "both" is reserved for a future dual-cart, never faked.
 */
import React from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  StyleSheet,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET } from '../theme/type';
import { elevation } from '../theme/elevation';
import { type CartKind } from './cartKind';
export type { CartKind } from './cartKind';

function CartGlyph({ kind, color }: { kind: CartKind; color: string }) {
  if (kind === 'both') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Feather name="coffee" size={16} color={color} />
        <Feather name="shopping-bag" size={16} color={color} />
      </View>
    );
  }
  const name = kind === 'food' ? 'coffee' : kind === 'grocery' ? 'shopping-bag' : 'shopping-cart';
  return <Feather name={name} size={20} color={color} />;
}

function cartA11y(kind: CartKind, badge?: number): string {
  const n = badge ? `, ${badge} items` : '';
  if (kind === 'food') return `Food cart${n}`;
  if (kind === 'grocery') return `Grocery cart${n}`;
  if (kind === 'both') return `Food and grocery carts${n}. Checkouts are separate.`;
  return `Cart${n}`;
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
  accent: string;
  accentSoft: string;
  cartKind?: CartKind;
}

export const TAB_BAR_HEIGHT = 56;
export const TAB_BAR_FLOAT_GAP = 10;

export function TabBar({ tabs, activeTab, onTabPress, accent, accentSoft, cartKind = 'empty' }: TabBarProps) {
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
            borderColor: colors.border,
          },
          elevation(colors.shadow, 'raised'),
        ]}
        accessibilityRole="tablist"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const isCart = tab.key === 'cart';
          const color = isActive ? accent : colors.textMuted;
          const a11y = isCart ? cartA11y(cartKind, tab.badge) : `${tab.label}${tab.badge ? `, ${tab.badge} items` : ''}`;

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
              <View
                style={[
                  styles.iconWrap,
                  isActive && { backgroundColor: accentSoft },
                ]}
              >
                {isCart ? <CartGlyph kind={cartKind} color={color} /> : <Feather name={tab.icon} size={20} color={color} />}
                {tab.badge != null && tab.badge > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.danger }]}>
                    <Text style={[styles.badgeText, { color: colors.textOnError }]}>
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[styles.label, { color }, isActive && styles.labelActive]}
                maxFontSizeMultiplier={1.2}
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
    height: TAB_BAR_HEIGHT,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MIN_TAP_TARGET,
    gap: 2,
    paddingVertical: 6,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 26,
    borderRadius: 14,
  },
  label: { fontSize: 10, fontWeight: '500' },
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
