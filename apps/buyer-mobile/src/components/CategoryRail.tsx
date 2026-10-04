/**
 * CategoryRail — circular icon tiles for grocery categories.
 * Icon is keyword-matched (dairy, bakery, fruits…); falls back to a package icon.
 */
import React from 'react';
import { FlatList, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';

const ICONS: { match: RegExp; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { match: /dairy|milk|curd|paneer|cheese/i, icon: 'droplet' },
  { match: /bakery|bread|bun|cake/i, icon: 'coffee' },
  { match: /fruit|vegetable|veg|produce|fresh/i, icon: 'sun' },
  { match: /snack|chips|biscuit|namkeen/i, icon: 'package' },
  { match: /drink|beverage|juice|water|tea|coffee/i, icon: 'coffee' },
  { match: /meat|chicken|fish|egg/i, icon: 'target' },
  { match: /personal|care|beauty|hygiene/i, icon: 'heart' },
  { match: /clean|home|household/i, icon: 'home' },
  { match: /baby|kid/i, icon: 'smile' },
  { match: /pharma|medicine|health/i, icon: 'plus-circle' },
];

function iconFor(name: string): React.ComponentProps<typeof Feather>['name'] {
  return ICONS.find((i) => i.match.test(name))?.icon ?? 'shopping-bag';
}

interface CategoryRailProps {
  categories: { value: string; count: number }[];
  active?: string;
  onPress: (value: string) => void;
}

export function CategoryRail({ categories, active, onPress }: CategoryRailProps) {
  const { colors, radius, space } = useTheme();

  return (
    <FlatList
      horizontal
      showsHorizontalScrollIndicator={false}
      data={categories}
      keyExtractor={(c: { value: string }) => c.value}
      contentContainerStyle={{ gap: space.sm, paddingRight: space.md, paddingVertical: space['2xs'] }}
      renderItem={({ item }: { item: { value: string; count: number } }) => {
        const selected = active === item.value;
        return (
          <TouchableOpacity
            onPress={() => onPress(item.value)}
            testID={`home-category-${item.value}`}
            style={{ width: 76, alignItems: 'center', gap: 6 }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.value}, ${item.count} items`}
          >
            <View
              style={{
                width: 60,
                height: 60,
                borderRadius: radius.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? colors.accent : colors.surface,
                borderWidth: 1,
                borderColor: selected ? colors.accent : colors.border,
              }}
            >
              <Feather name={iconFor(item.value)} size={24} color={selected ? colors.textOnAccent : colors.accent} />
            </View>
            <Text
              style={[type.caption, { color: selected ? colors.accent : colors.textSecondary, textAlign: 'center' }]}
              numberOfLines={2}
              maxFontSizeMultiplier={1.4}
            >
              {item.value}
            </Text>
          </TouchableOpacity>
        );
      }}
    />
  );
}
