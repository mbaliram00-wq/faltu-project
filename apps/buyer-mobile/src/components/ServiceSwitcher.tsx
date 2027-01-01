/**
 * ServiceSwitcher — Food / Grocery. Labels always visible, including the
 * floating twin. Icons alone are ambiguous once the inline row has scrolled off.
 * Mode: ServiceContext only.
 */
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { elevation } from '../theme/elevation';
import { useService, FOOD_CONFIG, GROCERY_CONFIG } from '../state/ServiceContext';
import { useLocale } from '../i18n/LocaleProvider';

export type ServiceMode = 'food' | 'grocery';

const OPTIONS = [FOOD_CONFIG, GROCERY_CONFIG] as const;

interface ServiceSwitcherProps {
  compact?: boolean;
  available?: ServiceMode[];
  loading?: boolean;
  /**
   * bare = the switcher owns no surface of its own (transparent, borderless,
   * no shadow). The floating twin already draws one capsule around it, so a
   * second outlined pill inside would read as two stacked chrome pieces.
   */
  bare?: boolean;
}

export function ServiceSwitcher({ compact = false, available, loading = false, bare = false }: ServiceSwitcherProps) {
  const { colors, isDark } = useTheme();
  const { mode, setMode } = useService();
  const { t } = useLocale();

  return (
    <View
      style={[
        styles.wrap,
        compact ? styles.wrapCompact : styles.wrapFull,
        bare
          ? { borderWidth: 0, backgroundColor: 'transparent' }
          : {
              backgroundColor: isDark ? colors.surfaceHigh : colors.surface,
              borderColor: colors.border,
              ...(compact ? elevation(colors.shadow, 'raised') : elevation(colors.shadow, 'card')),
            },
      ]}
      accessibilityRole="tablist"
      accessibilityLabel={t('service.selector')}
      accessibilityState={{ busy: loading }}
    >
      {OPTIONS.map((opt) => {
        const isActive = opt.key === mode;
        const label = t(opt.key === 'food' ? 'service.food' : 'service.grocery');
        const enabled = !available || available.includes(opt.key);
        const disabled = !enabled || loading;
        const optionTint = isDark ? opt.tintDark : opt.tint;
        const optionOnTint = isDark ? opt.onTintDark : opt.onTint;
        const iconColor = isActive ? optionOnTint : optionTint;
        const pillBg = isActive
          ? optionTint
          : (isDark ? 'transparent' : colors.surfaceLow);
        return (
          <TouchableOpacity
            key={opt.key}
            testID={`home-service-${opt.key}`}
            style={[
              styles.pill,
              compact ? styles.pillCompact : styles.pillFull,
              { backgroundColor: pillBg, opacity: disabled ? DISABLED_OPACITY : 1 },
            ]}
            activeOpacity={0.85}
            disabled={disabled}
            onPress={() => setMode(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive, disabled, busy: loading }}
            accessibilityLabel={enabled ? t('service.switchTo').replace('{service}', label) : t('service.unavailable').replace('{service}', label)}
            accessibilityHint={isActive ? t('service.activeHint').replace('{service}', label) : t('service.activateHint').replace('{service}', label)}
          >
            <Feather name={opt.icon} size={16} color={iconColor}  importantForAccessibility="no" />
            <Text
              style={[compact ? type.caption : type.label, { color: isActive ? optionOnTint : colors.text }]}
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
      {loading ? (
        <View style={styles.busy} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.textMuted} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    padding: 3,
  },
  wrapFull: { alignSelf: 'stretch', marginTop: 4 },
  wrapCompact: { alignSelf: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 999,
  },
  pillFull: { flex: 1, minHeight: MIN_TAP_TARGET, paddingHorizontal: 12 },
  pillCompact: { minHeight: MIN_TAP_TARGET, paddingHorizontal: 12 },
  busy: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
