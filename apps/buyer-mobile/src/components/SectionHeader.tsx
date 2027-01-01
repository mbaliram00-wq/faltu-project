/**
 * SectionHeader — one heading recipe for every rail/section with an optional
 * trailing action ("See all"). Keeps Home/Search/Orders headings identical.
 */
import React from 'react';
import { Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function SectionHeader({ title, subtitle, actionLabel, onAction }: SectionHeaderProps) {
  const { colors, space } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width <= 360 || fontScale >= 1.3;
  return (
    <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', justifyContent: 'space-between', gap: space.xs, marginTop: space.md, marginBottom: space.xs }}>
      <View style={{ flex: compact ? 0 : 1, minWidth: 0 }}>
        <Text
          style={[type.section, { color: colors.text }]}
          accessibilityRole="header"
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          style={{ minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, maxWidth: compact ? '100%' : '45%', alignSelf: compact ? 'flex-start' : 'center', flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: space.xs }}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}, ${title}`}
        >
          <Text style={[type.label, { color: colors.accent, flexShrink: 1 }]}>{actionLabel}</Text>
          <Feather name="chevron-right" size={16} color={colors.accent} accessible={false}  importantForAccessibility="no" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
