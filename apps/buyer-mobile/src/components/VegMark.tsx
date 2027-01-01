/**
 * VegMark — Indian q-commerce veg/non-veg marker (green/red square + dot).
 */
import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';

export function VegMark({ veg, size = 14 }: { veg?: boolean | null; size?: number }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  if (veg == null) return null;
  const color = veg ? colors.stockAvailable : colors.stockUnavailable;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 3,
        borderWidth: 1.5,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityLabel={veg ? t('product.vegetarian') : t('product.nonVegetarian')}
    >
      <View style={{ width: size / 2.6, height: size / 2.6, borderRadius: size / 5, backgroundColor: color }} />
    </View>
  );
}
