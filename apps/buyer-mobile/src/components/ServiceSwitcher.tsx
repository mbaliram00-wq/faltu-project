/**
 * ServiceSwitcher — pill tabs for Food / Grocery (more services deferred).
 * Used at the top of HomeScreen.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';

export type ServiceMode = 'food' | 'grocery';

interface ServiceSwitcherProps {
  active: ServiceMode;
  onChange: (mode: ServiceMode) => void;
}

const OPTIONS: { key: ServiceMode; label: string; icon: 'sun' | 'shopping-bag' }[] = [
  { key: 'food', label: 'Food', icon: 'sun' },
  { key: 'grocery', label: 'Grocery', icon: 'shopping-bag' },
];

export function ServiceSwitcher({ active, onChange }: ServiceSwitcherProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceLow, borderColor: colors.border }]}>
      {OPTIONS.map((opt) => {
        const isActive = opt.key === active;
        return (
          <TouchableOpacity
            key={opt.key}
            style={[
              styles.pill,
              isActive
                ? { backgroundColor: colors.accent }
                : { backgroundColor: 'transparent' },
            ]}
            activeOpacity={0.7}
            onPress={() => onChange(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={`Switch to ${opt.label}`}
          >
            <Feather
              name={opt.icon}
              size={14}
              color={isActive ? colors.textOnAccent : colors.textMuted}
            />
            <Text
              style={[
                styles.pillText,
                { color: isActive ? colors.textOnAccent : colors.textMuted },
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 2,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    borderRadius: 8,
  },
  pillText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
