/**
 * SettingsRow — one row of the settings control center.
 *
 * Interaction types are explicit so a row never lies about what tapping does:
 * - `navigation`  chevron, opens a screen
 * - `selection`   chevron + current value, opens a choice screen
 * - `switch`      immediate toggle, announces on/off
 * - `action`      runs something (link, destructive confirm)
 *
 * Accessibility: label always states what the setting is; the value is spoken
 * as part of the label, and the accessibilityHint says what activation does.
 */
import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';

export type SettingsRowInteraction = 'navigation' | 'selection' | 'switch' | 'action';

export interface SettingsRowProps {
  icon: React.ComponentProps<typeof Feather>['name'];
  title: string;
  /** Shown under the title. Voice-over reads title + value, not this. */
  description?: string;
  /** Current value — rendered right-aligned, and appended to the label. */
  value?: string;
  interaction: SettingsRowInteraction;
  onPress: () => void;
  checked?: boolean;
  /** Destructive rows get the danger treatment and never a chevron. */
  destructive?: boolean;
  disabled?: boolean;
  /** Screen-reader consequence of activating the row. */
  hint?: string;
  testID?: string;
}

export function SettingsRow({
  icon,
  title,
  description,
  value,
  interaction,
  onPress,
  checked,
  destructive,
  disabled,
  hint,
  testID,
}: SettingsRowProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const tint = destructive ? colors.danger : colors.accentDeep;
  const label = value ? `${title}, ${value}` : title;
  const state =
    interaction === 'switch'
      ? { checked: Boolean(checked) }
      : interaction === 'selection'
        ? { selected: false }
        : undefined;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole={interaction === 'switch' ? 'switch' : 'button'}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ ...state, disabled: Boolean(disabled) }}
      style={[s.row, disabled && s.rowDisabled]}
    >
      <View style={[s.icon, { backgroundColor: colors.accentPale }]}>
        <Feather name={icon} size={16} color={tint} />
      </View>
      <View style={s.labels}>
        <Text style={[type.bodyStrong, { color: destructive ? colors.danger : colors.text }]} numberOfLines={2}>
          {title}
        </Text>
        {description ? (
          <Text style={s.description} numberOfLines={3}>
            {description}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={s.value} numberOfLines={1} importantForAccessibility="no">
          {value}
        </Text>
      ) : null}
      {interaction === 'switch' ? (
        <View
          style={[
            s.switchTrack,
            { backgroundColor: checked ? colors.accent : colors.surfaceHigh, borderColor: colors.border },
          ]}
          importantForAccessibility="no"
        >
          <View style={[s.switchThumb, { backgroundColor: colors.surfaceHighest, alignSelf: checked ? 'flex-end' : 'flex-start' }]} />
        </View>
      ) : interaction === 'navigation' || interaction === 'selection' ? (
        <Feather name="chevron-right" size={16} color={colors.textMuted} importantForAccessibility="no" />
      ) : null}
    </TouchableOpacity>
  );
}

/** Grouped card wrapper: hairline dividers between rows, rounded surface. */
export function SettingsGroup({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[s.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {items.map((child, i) => (
        <View
          key={i}
          style={
            i === items.length - 1
              ? undefined
              : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }
          }
        >
          {child}
        </View>
      ))}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
      minHeight: MIN_TAP_TARGET + 8,
    },
    rowDisabled: { opacity: 0.5 },
    icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    labels: { flex: 1, gap: 1 },
    description: { color: colors.textMuted, fontSize: 13 },
    value: { color: colors.textMuted, fontSize: 14, maxWidth: '45%' },
    switchTrack: {
      width: 48,
      height: 28,
      borderRadius: 14,
      borderWidth: StyleSheet.hairlineWidth,
      padding: 3,
      justifyContent: 'center',
    },
    switchThumb: { width: 22, height: 22, borderRadius: 11 },
    group: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden', marginTop: 8 },
  });
}
