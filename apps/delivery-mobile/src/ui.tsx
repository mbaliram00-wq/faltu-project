/**
 * Rider UI primitives — operational density, one-hand reach, 48dp targets.
 * Theme-driven; no local colors.
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppTheme, MIN_TAP } from './theme';

export function Screen({
  children,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const t = useAppTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.colors.bg }}
      contentContainerStyle={{ padding: t.space.md, gap: t.space.sm, paddingBottom: t.space.xl }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={t.colors.accent} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({
  children,
  tone = 'default',
}: {
  children: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'error' | 'info';
}) {
  const t = useAppTheme();
  const surface =
    tone === 'success'
      ? t.colors.statusSuccessSurface
      : tone === 'warning'
        ? t.colors.statusWarningSurface
        : tone === 'error'
          ? t.colors.statusErrorSurface
          : tone === 'info'
            ? t.colors.statusInfoSurface
            : t.colors.surface;
  return (
    <View
      style={{
        backgroundColor: surface,
        borderColor: t.colors.border,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: t.radius.md,
        padding: t.space.md,
        gap: t.space.xs,
      }}
    >
      {children}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const t = useAppTheme();
  return (
    <Text style={{ color: t.colors.textSecondary, fontWeight: '700', fontSize: 13, letterSpacing: 0.4 }}>
      {children}
    </Text>
  );
}

export function Body({ children, muted, strong }: { children: ReactNode; muted?: boolean; strong?: boolean }) {
  const t = useAppTheme();
  return (
    <Text
      style={{
        color: muted ? t.colors.textMuted : t.colors.text,
        fontWeight: strong ? '700' : '400',
        fontSize: 14,
      }}
    >
      {children}
    </Text>
  );
}

export function Big({ children, tone = 'text' }: { children: ReactNode; tone?: 'text' | 'accent' | 'danger' }) {
  const t = useAppTheme();
  const color = tone === 'accent' ? t.colors.accent : tone === 'danger' ? t.colors.statusError : t.colors.textStrong;
  return <Text style={{ color, fontSize: 24, fontWeight: '800' }}>{children}</Text>;
}

export function StatusChip({ label, tone }: { label: string; tone: 'success' | 'warning' | 'error' | 'info' }) {
  const t = useAppTheme();
  const color =
    tone === 'success'
      ? t.colors.statusSuccess
      : tone === 'warning'
        ? t.colors.statusWarning
        : tone === 'error'
          ? t.colors.statusError
          : t.colors.statusInfo;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderColor: color,
        borderWidth: 1,
        borderRadius: t.radius.full,
        paddingHorizontal: 10,
        paddingVertical: 4,
      }}
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  disabled,
  loading,
  tone = 'primary',
  sublabel,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  /**
   * primary = the next operational action.
   * warning = a blocking condition the rider must clear first (no GPS, no
   *   permission). Distinct from `danger`, which is destructive/irreversible.
   * neutral = secondary, safe to ignore for now.
   */
  tone?: 'primary' | 'warning' | 'danger' | 'neutral';
  sublabel?: string;
  accessibilityHint?: string;
}) {
  const t = useAppTheme();
  const bg =
    tone === 'danger'
      ? t.colors.danger
      : tone === 'warning'
        ? t.colors.statusWarning
        : tone === 'neutral'
          ? t.colors.bgRaised
          : t.colors.accent;
  const fg =
    tone === 'neutral' ? t.colors.text : tone === 'warning' ? '#0f172a' : t.isDark ? '#0f172a' : '#ffffff';
  const blocked = Boolean(disabled) || Boolean(loading);
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={blocked}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: blocked, busy: Boolean(loading) }}
      style={{
        minHeight: MIN_TAP,
        backgroundColor: bg,
        opacity: blocked ? 0.5 : 1,
        borderRadius: t.radius.md,
        paddingHorizontal: t.space.md,
        paddingVertical: t.space.sm,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        flexGrow: 1,
      }}
    >
      <Text style={{ color: fg, fontWeight: '800', fontSize: 16 }}>
        {loading ? 'Working…' : label}
      </Text>
      {sublabel ? <Text style={{ color: fg, fontSize: 11, opacity: 0.85 }}>{sublabel}</Text> : null}
    </TouchableOpacity>
  );
}

export function Row({ children }: { children: ReactNode }) {
  const t = useAppTheme();
  return <View style={{ flexDirection: 'row', gap: t.space.xs, alignItems: 'stretch' }}>{children}</View>;
}

export function KeyValue({ label, value }: { label: string; value: string }) {
  const t = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.sm }}>
      <Text style={{ color: t.colors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: t.colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  const t = useAppTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: t.space.xl, gap: t.space.xs }}>
      <Text style={{ color: t.colors.text, fontWeight: '700', fontSize: 16, textAlign: 'center' }}>{title}</Text>
      <Text style={{ color: t.colors.textMuted, fontSize: 13, textAlign: 'center' }}>{hint}</Text>
    </View>
  );
}

/** Error surface: what happened + what is safe + what to do next. Announced. */
export function ErrorBanner({ title, safe, next }: { title: string; safe: string; next: string }) {
  const t = useAppTheme();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{
        backgroundColor: t.colors.statusErrorSurface,
        borderColor: t.colors.statusError,
        borderWidth: 1,
        borderRadius: t.radius.md,
        padding: t.space.sm,
        gap: 2,
      }}
    >
      <Text style={{ color: t.colors.statusError, fontWeight: '800', fontSize: 14 }}>{title}</Text>
      <Text style={{ color: t.colors.textSecondary, fontSize: 12 }}>{safe}</Text>
      <Text style={{ color: t.colors.text, fontSize: 13, fontWeight: '600' }}>{next}</Text>
    </View>
  );
}

export function LabeledInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  id,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  id?: string;
}) {
  const t = useAppTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.colors.textSecondary, fontWeight: '600', fontSize: 13 }}>{label}</Text>
      <TextInput
        nativeID={id}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.colors.textMuted}
        secureTextEntry={secureTextEntry}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        style={{
          minHeight: MIN_TAP,
          borderWidth: 1,
          borderColor: t.colors.borderStrong,
          borderRadius: t.radius.md,
          paddingHorizontal: t.space.sm,
          paddingVertical: t.space.xs,
          color: t.colors.text,
          backgroundColor: t.colors.bgRaised,
          fontSize: 14,
        }}
      />
    </View>
  );
}

export function Spinner() {
  const t = useAppTheme();
  return <ActivityIndicator color={t.colors.accent} />;
}
