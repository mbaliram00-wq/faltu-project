/**
 * SectionHeader — one heading recipe for every rail/section with an optional
 * trailing action ("See all"). Keeps Home/Search/Orders headings identical.
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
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
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, marginBottom: space.xs }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.section, { color: colors.text }]} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>{subtitle}</Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          style={{ minHeight: MIN_TAP_TARGET, flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: space.xs }}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}, ${title}`}
        >
          <Text style={[type.label, { color: colors.accent }]}>{actionLabel}</Text>
          <Feather name="chevron-right" size={16} color={colors.accent} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
