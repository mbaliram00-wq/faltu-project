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

const ThemeCtx = createContext<Theme | null>(null);
const ReduceMotionCtx = createContext(true);

export function ThemeProvider({ dark, children }: { dark: boolean; children: ReactNode }) {
  // Partner surfaces use Faltu's shared light/dark brand tokens.
  const theme = useFaltuTheme({ dark });
  const reduceMotion = useSystemReduceMotion();
  return (
    <ThemeCtx.Provider value={theme}>
      <ReduceMotionCtx.Provider value={reduceMotion}>{children}</ReduceMotionCtx.Provider>
    </ThemeCtx.Provider>
  );
}

export function useOpsTheme(): Theme {
  const t = useContext(ThemeCtx);
  if (!t) throw new Error('useOpsTheme must be used inside ThemeProvider');
  return t;
}

export type Tone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

/** One native preference subscription per shell, not per animated element. */
function useSystemReduceMotion(): boolean {
  // Avoid starting decorative motion before the initial preference is known.
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let active = true;
    let eventReceived = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      eventReceived = true;
      if (active) setReduce(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active && !eventReceived) setReduce(value);
    }).catch(() => {
      // Retain the conservative default (or a newer event) on read failure.
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}

function useReduceMotion(): boolean {
  return useContext(ReduceMotionCtx);
}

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
  children,
}: PressProps) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduce) {
      scale.stopAnimation();
      scale.setValue(1);
    }
    return () => scale.stopAnimation();
  }, [reduce, scale]);
  const animate = (to: number) => {
    if (reduce) return;
    Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  };
  return (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      onPressIn={() => animate(0.97)}
      onPressOut={() => animate(1)}
      hitSlop={10}
      style={[style, { transform: [{ scale }] }]}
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
  accessibilityState?: { selected?: boolean };
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Btn({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  compact,
  style,
}: BtnProps) {
  const theme = useOpsTheme();
  const { colors, radius } = theme;
  const bg =
    variant === 'primary' ? colors.accent
    : variant === 'danger' ? colors.danger
    : variant === 'soft' ? colors.statusInfoSurface
    : 'transparent';
  const fg =
    variant === 'primary' ? colors.textOnAccentPrimary
    : variant === 'danger' ? colors.textOnError
    : variant === 'soft' ? colors.text
    : colors.accent;
  const isDisabled = disabled || loading;
  const border =
    variant === 'ghost' || isDisabled ? { borderWidth: 1, borderColor: colors.borderStrong } : {};
  return (
    <Press
      onPress={onPress}
      disabled={isDisabled}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading, ...(accessibilityState ?? {}) }}
      style={[
        styles.btn,
        { borderRadius: radius.md, backgroundColor: bg, opacity: isDisabled ? 0.5 : 1 },
        compact ? styles.btnCompact : null,
        border,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <Text style={[styles.btnText, { color: fg, textAlign: 'center', flexShrink: 1 }, compact ? styles.btnTextCompact : null]}>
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
      style={{ color: colors.text, fontSize: 14, fontWeight: '700', marginTop: space.md, marginBottom: space.xs }}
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
        minWidth: 104,
        minHeight: 76,
        justifyContent: 'center',
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: theme.space.md,
      }}
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={{ color: fg, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={1}>{value}</Text>
      <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 3 }} numberOfLines={1}>{label}</Text>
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
  const reduce = useReduceMotion();
  const opacity = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (reduce) {
      opacity.setValue(0.5);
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
  const reduce = useReduceMotion();
  const { fg, bg } = toneColors(theme, tone);
  const translate = useRef(new Animated.Value(8)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!message) return;
    if (reduce) {
      translate.setValue(0);
      opacity.setValue(1);
      return;
    }
    translate.setValue(8);
    opacity.setValue(0);
    const animation = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(translate, { toValue: 0, speed: 30, bounciness: 0, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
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
      <Text accessibilityLiveRegion="polite" style={{ color: fg, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{message}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCompact: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center' },
  btnText: { fontSize: 14, fontWeight: '700' },
  btnTextCompact: { fontSize: 12 },
});
