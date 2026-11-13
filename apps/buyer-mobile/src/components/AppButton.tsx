import React from 'react';
import { Text, TouchableOpacity, StyleSheet } from 'react-native';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';

type Variant = 'primary' | 'ghost' | 'danger';

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  disabled,
  testID,
}: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors, radius, space, isDark } = useTheme();
  const bg = variant === 'primary' ? colors.accent : variant === 'danger' ? colors.danger : 'transparent';
  const color =
    variant === 'primary' ? (isDark ? colors.textOnAccentPrimary : colors.textOnAccent)
    : variant === 'danger' ? colors.textOnError
    : colors.textSecondary;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={[
        styles.btn,
        {
          backgroundColor: bg,
          borderColor: variant === 'ghost' ? colors.border : 'transparent',
          borderWidth: variant === 'ghost' ? 1 : 0,
          borderRadius: radius.sm,
          paddingHorizontal: space.md,
          opacity: disabled ? DISABLED_OPACITY : 1,
        },
      ]}
    >
      <Text style={[type.label, { color }]}>{title}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
});
