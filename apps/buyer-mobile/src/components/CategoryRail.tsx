/**
 * CategoryRail — wrapped intent chips. No horizontal list: a sideways
 * category scroller inside the home scroll steals vertical flicks.
 * Icon is keyword-matched (utils/categoryIcon); falls back to a bag icon.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useService } from '../state/ServiceContext';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { categoryIcon } from '../utils/categoryIcon';
import { mediaTint } from '../utils/mediaTint';
import { useLocale } from '../i18n/LocaleProvider';

interface CategoryRailProps {
  categories: { value: string; count: number }[];
  active?: string;
  onPress: (value: string) => void;
}

export function CategoryRail({ categories, active, onPress }: CategoryRailProps) {
  const { colors, radius, space, isDark } = useTheme();
  const { config } = useService();
  const { t } = useLocale();

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {categories.map((item) => {
        const selected = active === item.value;
        return (
          <TouchableOpacity
            key={item.value}
            onPress={() => onPress(item.value)}
            testID={`home-category-${item.value}`}
            style={{
              flexGrow: 1,
              flexBasis: '22%',
              maxWidth: '25%',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              minHeight: MIN_TAP_TARGET + 16,
              paddingVertical: 8,
              paddingHorizontal: 4,
              borderRadius: radius.md,
              backgroundColor: selected ? config.tintSoft : colors.surface,
              borderWidth: 1,
              borderColor: selected ? config.tint : colors.border,
            }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.value}, ${item.count} ${t(item.count === 1 ? 'category.item' : 'category.items')}`}
          >
            <View style={[styles.iconWrap, { backgroundColor: mediaTint(item.value, isDark), borderRadius: 14 }]}>
              <Feather
                name={categoryIcon(item.value)}
                size={22}
                color={selected ? config.tint : colors.text}
               importantForAccessibility="no" />
            </View>
            <Text
              style={[type.caption, { color: selected ? config.tint : colors.text, textAlign: 'center' }]}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              {item.value}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
