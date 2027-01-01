/**
 * StickyCartBar — bottom bar shown when cart has items.
 * Appears above the tab bar on Home/Search/Restaurant/Product screens.
 * Safe-area aware, does not cover content.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { maxContentWidth } from '../theme/adaptive';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';
import { formatPaisa } from './PriceText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_HEIGHT, TAB_BAR_FLOAT_GAP } from '../nav/TabBar';

interface StickyCartBarProps {
  cartCount: number;
  subtotalPaisa?: number;
  /** Real fee gap from city config. Never invent "free". */
  nudge?: string;
  /** 0–1 progress toward the nudge target (free-delivery bar). Omit when unknown. */
  progress?: number;
  onPress: () => void;
  aboveTab?: boolean;
}

export function StickyCartBar({ cartCount, subtotalPaisa, nudge, progress, onPress, aboveTab = true }: StickyCartBarProps) {
  const { colors, radius, space } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useLocale();
  const cartLabel = t('nav.cart');
  const countLabel = `${cartCount} ${t(cartCount === 1 ? 'category.item' : 'category.items')}`;
  const showSubtotal = subtotalPaisa != null && Number.isSafeInteger(subtotalPaisa) && subtotalPaisa >= 0;
  const subtotalLabel = showSubtotal && subtotalPaisa != null ? formatPaisa(subtotalPaisa) : null;
  const showProgress = Boolean(nudge) && progress != null && Number.isFinite(progress);

  if (cartCount === 0) return null;

  return (
    <TouchableOpacity
      testID="sticky-cart-bar"
      style={[
        styles.bar,
        {
          backgroundColor: colors.accent,
          paddingBottom: space.xs + 2,
          marginBottom: (aboveTab ? TAB_BAR_HEIGHT + TAB_BAR_FLOAT_GAP : 0) + Math.max(insets.bottom, 8),
          maxWidth: maxContentWidth(),
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          shadowColor: colors.shadow,
        },
      ]}
      activeOpacity={0.85}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[cartLabel, countLabel, subtotalLabel, nudge].filter(Boolean).join(', ')}
    >
      <View style={styles.info}>
        <View style={styles.infoRow}>
          <Feather name="shopping-cart" size={18} color={colors.textOnAccentPrimary} accessible={false}  importantForAccessibility="no" />
          <Text style={[type.label, { color: colors.textOnAccentPrimary }]} numberOfLines={1}>
            {countLabel}
          </Text>
          {subtotalLabel != null ? (
            <Text style={[type.caption, { color: colors.textOnAccentMutedPrimary }]} numberOfLines={1}>
              {subtotalLabel}
            </Text>
          ) : null}
        </View>
        {nudge ? (
          <Text style={[type.caption, { color: colors.textOnAccentMutedPrimary }]} numberOfLines={1}>
            {nudge}
          </Text>
        ) : null}
        {showProgress && progress != null ? (
          <View style={styles.progressTrack} testID="sticky-cart-progress">
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: colors.textOnAccentPrimary,
                  width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`,
                },
              ]}
            />
          </View>
        ) : null}
      </View>
      <View style={styles.cta}>
        <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary, flexShrink: 1 }]}>{cartLabel}</Text>
        <Feather name="chevron-right" size={16} color={colors.textOnAccentPrimary} accessible={false}  importantForAccessibility="no" />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignSelf: 'center',
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: MIN_TAP_TARGET,
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    elevation: 8,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -3 },
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    marginTop: 3,
    alignSelf: 'stretch',
    overflow: 'hidden',
    // Translucent white over the accent bar — reads in both themes; no on-accent track token exists.
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    maxWidth: '45%',
  },
});
