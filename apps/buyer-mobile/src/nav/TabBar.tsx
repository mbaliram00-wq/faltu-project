/**
 * TabBar — custom bottom navigation using Faltu tokens.
 * 5 tabs: Home · Search · Cart · Orders · Profile (Swiggy pattern)
 * Badge support for unread notifications and cart count.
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
}

export const TAB_BAR_HEIGHT = 56;

export function TabBar({ tabs, activeTab, onTabPress }: TabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const padBottom = Math.max(insets.bottom, 0);

  return (
    <View
      style={[
        styles.tabBar,
        {
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
          paddingBottom: padBottom,
          height: TAB_BAR_HEIGHT + padBottom,
        },
      ]}
      accessibilityRole="tablist"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        const activeColor = colors.accent;
        const inactiveColor = colors.textMuted;

        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.tab}
            activeOpacity={0.7}
            onPress={() => onTabPress(tab.key)}
            accessibilityRole="tab"
            accessibilityLabel={`${tab.label}${tab.badge ? `, ${tab.badge} items` : ''}`}
            accessibilityState={{ selected: isActive }}
          >
            <View style={styles.iconWrap}>
              <Feather
                name={tab.icon}
                size={20}
                color={isActive ? activeColor : inactiveColor}
              />
              {tab.badge != null && tab.badge > 0 ? (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: colors.danger, top: -2, right: -8 },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: colors.surface }]}>
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[
                styles.label,
                { color: isActive ? activeColor : inactiveColor },
                isActive && styles.labelActive,
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 2,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 10,
    fontWeight: '500',
  },
  labelActive: {
    fontWeight: '700',
  },
  badge: {
    position: 'absolute',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '700',
  },
});
