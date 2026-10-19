/**
 * Local RN UI kit for the ops shells (partner / kitchen mobile).
 *
 * Small on purpose: primitives only, themed from @faltu/web-tokens/rn via
 * ThemeProvider, with a11y props and press/motion feedback baked in. Kept
 * app-local because the two shells are the only consumers and layouts diverge.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme, type FaltuTheme } from '@faltu/web-tokens/rn';

export type Theme = FaltuTheme & { isDark: boolean };

/** Respects the OS "remove animations" setting — checked once per mount. */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setReduce(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  return reduce;
}

const ThemeCtx = createContext<Theme | null>(null);

/** Store-floor light shell. Yellow CTA + green nav — Blinkit Partners pattern, not a pixel copy. */
const FLOOR_LIGHT = {
  bg: '#F6F3EA',
  bgRaised: '#EFEADF',
  surface: '#FFFFFF',
  surfaceLow: '#FBF9F4',
  surfaceHigh: '#FFF8DC',
  text: '#1A1A1A',
  textStrong: '#111111',
  textSecondary: '#3D3D3D',
  textMuted: '#6B6560',
  border: '#E4DCC8',
  borderStrong: '#CDBF9A',
  accent: '#0C831F',
  accentStrong: '#0A6E1A',
  accentDeep: '#063D10',
  textOnAccent: '#FFFFFF',
  focusRing: '#0C831F',
  statusSuccess: '#0C831F',
};

export function ThemeProvider({ dark, floor, children }: { dark: boolean; floor?: boolean; children: ReactNode }) {
  const theme = useFaltuTheme({ dark });
  const value = floor && !dark ? { ...theme, colors: { ...theme.colors, ...FLOOR_LIGHT } } : theme;
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useOpsTheme(): Theme {
  const t = useContext(ThemeCtx);
  if (!t) throw new Error('useOpsTheme must be used inside ThemeProvider');
  return t;
}

export type Tone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

export function toneColors(theme: Theme, tone: Tone): { fg: string; bg: string } {
  const c = theme.colors;
  switch (tone) {
    case 'success':
      return { fg: c.statusSuccess, bg: c.statusSuccessSurface };
    case 'warning':
      return { fg: c.statusWarning, bg: c.statusWarningSurface };
    case 'error':
      return { fg: c.statusError, bg: c.statusErrorSurface };
    case 'info':
      return { fg: c.statusInfo, bg: c.statusInfoSurface };
    default:
      return { fg: c.textSecondary, bg: c.surfaceHigh };
  }
}

/* ── Press feedback ────────────────────────────────────────────────────── */

interface PressProps {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'link' | 'tab' | 'none';
  accessibilityState?: { selected?: boolean; disabled?: boolean; busy?: boolean };
  accessibilityHint?: string;
  testID?: string;
  children: ReactNode;
}

// ponytail: one animated Pressable — the old Animated.View wrapper swallowed
// layout styles (flex/height) callers passed, so every layout use needed a
// manual parent View. Style + scale transform live on the same node now.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Press({
  onPress,
  onLongPress,
  disabled,
  style,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  accessibilityHint,
  testID,
  children,
}: PressProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduce = useReduceMotion();
  const animate = (to: number) =>
    Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  return (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      onPressIn={() => {
        if (!reduce) animate(0.97);
      }}
      onPressOut={() => {
        if (!reduce) animate(1);
      }}
      hitSlop={10}
      style={[style, { transform: [{ scale }] }]}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ ...accessibilityState, disabled: disabled || accessibilityState?.disabled }}
      accessibilityHint={accessibilityHint}
    >
      {children}
    </AnimatedPressable>
  );
}

/* ── Buttons ───────────────────────────────────────────────────────────── */

export type BtnVariant = 'primary' | 'ghost' | 'danger' | 'soft';

interface BtnProps {
  title: string;
  onPress?: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  icon?: React.ComponentProps<typeof Feather>['name'];
}

export function Btn({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  accessibilityLabel,
  accessibilityHint,
  compact,
  style,
  testID,
  icon,
}: BtnProps) {
  const theme = useOpsTheme();
  const { colors, radius } = theme;
  const bg =
    variant === 'primary' ? '#F8CB46'
    : variant === 'danger' ? colors.danger
    : variant === 'soft' ? colors.statusInfoSurface
    : 'transparent';
  const fg =
    variant === 'primary' ? '#1A1A1A'
    : variant === 'danger' ? colors.textOnError
    : variant === 'soft' ? colors.text
    : colors.accent;
  const border = variant === 'ghost' ? { borderWidth: 1, borderColor: colors.borderStrong } : {};
  const isDisabled = disabled || loading;
  return (
    <Press
      onPress={onPress}
      disabled={isDisabled}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.btn,
        { borderRadius: radius.md, backgroundColor: bg, opacity: isDisabled ? 0.5 : 1 },
        compact ? styles.btnCompact : null,
        border,
        style,
      ]}
      testID={testID}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Feather name={icon} size={compact ? 13 : 15} color={fg} />
          <Text style={[styles.btnText, { color: fg }, compact ? styles.btnTextCompact : null]} numberOfLines={1}>
            {title}
          </Text>
        </View>
      ) : (
        <Text style={[styles.btnText, { color: fg }, compact ? styles.btnTextCompact : null]} numberOfLines={1}>
          {title}
        </Text>
      )}
    </Press>
  );
}

/* ── Containers & display ──────────────────────────────────────────────── */

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, radius, space } = useOpsTheme();
  return (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: colors.border,
          padding: space.md,
          shadowColor: '#1A1A1A',
          shadowOpacity: 0.05,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
          elevation: 1,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const { colors, space } = useOpsTheme();
  return (
    <Text
      style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginTop: space.md, marginBottom: space.sm, letterSpacing: -0.2 }}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const theme = useOpsTheme();
  const { fg, bg } = toneColors(theme, tone);
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: theme.radius.full,
        borderWidth: 1,
        borderColor: fg,
        paddingHorizontal: 8,
        paddingVertical: 2,
        alignSelf: 'flex-start',
      }}
    >
      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }} accessibilityLabel={`Status ${label}`}>
        {label}
      </Text>
    </View>
  );
}

export function Kpi({ value, label, tone = 'neutral' }: { value: string; label: string; tone?: Tone }) {
  const theme = useOpsTheme();
  const { fg } = toneColors(theme, tone);
  return (
    <View
      style={{
        flex: 1,
        minWidth: 92,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.lg,
        borderWidth: 0,
        padding: theme.space.sm,
        shadowColor: '#1A1A1A',
        shadowOpacity: 0.04,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 1 },
        elevation: 1,
      }}
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={{ color: fg, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{value}</Text>
      <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function Empty({ icon, title, sub }: { icon: React.ComponentProps<typeof Feather>['name']; title: string; sub?: string }) {
  const theme = useOpsTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: theme.space.xl, gap: theme.space.xs }}>
      <Feather name={icon} size={40} color={theme.colors.textMuted} />
      <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: '600', textAlign: 'center' }}>{title}</Text>
      {sub ? <Text style={{ color: theme.colors.textMuted, fontSize: 12, textAlign: 'center' }}>{sub}</Text> : null}
    </View>
  );
}

export function Skeleton({ width, height = 14 }: { width: number | `${number}%`; height?: number }) {
  const theme = useOpsTheme();
  const opacity = useRef(new Animated.Value(0.5)).current;
  const reduce = useReduceMotion();
  useEffect(() => {
    if (reduce) {
      opacity.setValue(0.75);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 550, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 550, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduce]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: width as number,
        height,
        borderRadius: theme.radius.sm,
        backgroundColor: theme.colors.skeletonBase,
        opacity,
      }}
    />
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const { space } = useOpsTheme();
  return (
    <View style={{ gap: space.sm, paddingVertical: space.sm }} accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ gap: 6 }}>
          <Skeleton width="55%" />
          <Skeleton width="35%" height={11} />
        </View>
      ))}
    </View>
  );
}

/* ── Live status + toast ───────────────────────────────────────────────── */

export function LiveDot({ live }: { live: boolean }) {
  const theme = useOpsTheme();
  const color = live ? theme.colors.statusSuccess : theme.colors.statusWarning;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }} accessibilityLabel={live ? 'Live updates connected' : 'Live updates reconnecting'}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{live ? 'LIVE' : 'SYNCING'}</Text>
    </View>
  );
}

export function Toast({ message, tone = 'neutral' }: { message: string; tone?: Tone }) {
  const theme = useOpsTheme();
  const { fg, bg } = toneColors(theme, tone);
  const translate = useRef(new Animated.Value(8)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const reduce = useReduceMotion();
  useEffect(() => {
    if (!message) return;
    if (reduce) {
      translate.setValue(0);
      opacity.setValue(1);
      return;
    }
    translate.setValue(8);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(translate, { toValue: 0, speed: 30, bounciness: 0, useNativeDriver: true }),
    ]).start();
  }, [message, opacity, translate, reduce]);
  if (!message) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: theme.space.md,
        right: theme.space.md,
        bottom: theme.space.md,
        transform: [{ translateY: translate }],
        opacity,
        backgroundColor: bg,
        borderColor: fg,
        borderWidth: 1,
        borderRadius: theme.radius.md,
        paddingVertical: 10,
        paddingHorizontal: 12,
        zIndex: theme.z.toast,
      }}
    >
      <Text style={{ color: fg, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{message}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCompact: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  btnText: { fontSize: 14, fontWeight: '700' },
  btnTextCompact: { fontSize: 12 },
});
