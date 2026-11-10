/**
 * Rider UI primitives — operational density, one-hand reach, 48dp targets.
 * Theme-driven; no local colors.
 */
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type AnimatedValue,
} from 'react-native';
import { BlurView, type BlurTint } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { DeviceMotion } from 'expo-sensors';
// expo-glass-effect is iOS-only; loading it on Android breaks autolinking
// (the module has no Android projects). Guard the import so Android never
// resolves the native module.
let GlassView: any = null;
let isGlassEffectAPIAvailable: () => boolean = () => false;
let isLiquidGlassAvailable: () => boolean = () => false;
if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-glass-effect');
    GlassView = mod.GlassView;
    isGlassEffectAPIAvailable = mod.isGlassEffectAPIAvailable;
    isLiquidGlassAvailable = mod.isLiquidGlassAvailable;
  } catch {
    // Module not installed — degrade to blur.
  }
}
import Feather from '@expo/vector-icons/Feather';
import { GLASS, GLASS_OPAQUE, GLASS_POLICY, GLASS_SHADOW, MOTION, useAppTheme, MIN_TAP, TYPE } from './theme';

/**
 * Real Liquid Glass on iOS 26+ (app built with the iOS 26 SDK). Guarded: some
 * iOS 26 betas ship without the runtime API and crash on use, so both the
 * design and the API must be present.
 */
const NATIVE_GLASS = (() => {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
})();

/**
 * Barely-there specular drift: the top highlight leans with device tilt, the
 * way light moves across a curved surface. iOS-only and off under Reduce
 * Motion; the native material already does this on iOS 26.
 */
function useSpecularTilt(enabled: boolean): AnimatedValue | null {
  const tilt = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!enabled) return;
    DeviceMotion.setUpdateInterval(90);
    const sub = DeviceMotion.addListener(({ rotation }) => {
      // beta is radians (only rotationRate is degrees); ~30° of pitch is full tilt.
      const betaDeg = ((rotation?.beta ?? 0) * 180) / Math.PI;
      tilt.setValue(Math.max(-1, Math.min(1, betaDeg / 30)));
    });
    return () => sub.remove();
  }, [enabled, tilt]);
  return enabled ? tilt : null;
}

/**
 * OS accessibility preferences for glass. `reduceTransparency` swaps every
 * blur + film for an opaque surface; `reduceMotion` drops entrance and press
 * animation. Both are required on glass components (components.css rule 3).
 */
export function useGlassA11y() {
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let alive = true;
    // react-native-web ships isReduceMotionEnabled but not isReduceTransparencyEnabled.
    const transparencySupported = typeof AccessibilityInfo.isReduceTransparencyEnabled === 'function';
    void (transparencySupported
      ? AccessibilityInfo.isReduceTransparencyEnabled()
      : Promise.resolve(false)
    ).then((v) => {
      if (alive) setReduceTransparency(v);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setReduceMotion(v);
    });
    // Same web gap: subscribing to reduceTransparencyChanged is unsupported there.
    const transparency = transparencySupported
      ? AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduceTransparency)
      : null;
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      transparency?.remove();
      motion.remove();
    };
  }, []);
  return { reduceTransparency, reduceMotion };
}

/** Specular top rim: bright catch with a quick falloff, never a flat strip. */
function SpecularHighlight({ tilt }: { tilt?: AnimatedValue | null }) {
  const gradient = (
    <LinearGradient
      colors={GLASS.highlight}
      locations={[0, 0.4, 1]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
  if (!tilt) return gradient;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        ...(StyleSheet.absoluteFill as object),
        transform: [
          {
            translateY: tilt.interpolate({
              inputRange: [-1, 1],
              outputRange: [2.5, -2.5],
            }) as number,
          },
        ],
      }}
    >
      {gradient}
    </Animated.View>
  );
}

/**
 * Liquid-glass surface. Real backdrop blur on the floating chrome; a
 * translucent film + specular top rim everywhere. Falls back to the film
 * alone where the platform cannot blur (web, old Android), and to an opaque
 * surface under Reduce Transparency — never a hole.
 */
export function Glass({
  children,
  intensity = GLASS.chromeIntensity,
  tone = 'default',
  radius,
  style,
  shadow = false,
}: {
  children?: ReactNode;
  intensity?: number;
  tone?: 'default' | 'strong' | 'accent' | 'danger' | 'warning';
  radius?: number;
  style?: unknown;
  /** Floating chrome (tab bar, footer, sheet) casts; inline surfaces do not. */
  shadow?: boolean;
}) {
  const t = useAppTheme();
  const { reduceTransparency, reduceMotion } = useGlassA11y();
  // Drift only on floating chrome (shadow surfaces), the emulated path, and
  // never under Reduce Motion — the native material has its own specular.
  const tilt = useSpecularTilt(Boolean(shadow) && Platform.OS === 'ios' && !NATIVE_GLASS && !reduceMotion);
  const fill =
    tone === 'accent'
      ? GLASS.accentFill
      : tone === 'danger'
        ? GLASS.dangerFill
        : tone === 'warning'
          ? GLASS.warningFill
          : tone === 'strong'
            ? GLASS.fillStrong
            : GLASS.fill;
  const edge =
    tone === 'accent'
      ? GLASS.accentEdge
      : tone === 'danger'
        ? GLASS.dangerEdge
        : tone === 'warning'
          ? GLASS.warningEdge
          : GLASS.edge;
  const r = radius ?? t.radius.lg;
  // iOS renders true UIBlurEffect materials; Android uses dimezisBlurView.
  const tint: BlurTint = Platform.select({
    ios: intensity >= GLASS.chromeIntensity ? 'systemThinMaterialDark' : 'systemUltraThinMaterialDark',
    default: 'dark',
  }) as BlurTint;
  const surfaceStyle = {
    borderRadius: r,
    borderCurve: 'continuous' as const,
    overflow: 'hidden' as const,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
    backgroundColor: reduceTransparency ? t.colors[GLASS_OPAQUE[tone]] : fill,
  };
  const inner = (
    <>
      <SpecularHighlight tilt={tilt} />
      {children}
    </>
  );
  // Android skips the blur (GLASS_POLICY): translucent film + rim carry the
  // layer on their own there. Web/iOS keep the real backdrop blur; iOS 26+
  // swaps in the native Liquid Glass material, which already blurs, refracts
  // and adapts — the film is then folded into its tint.
  const blurred = GLASS_POLICY.blur && !reduceTransparency;
  const nativeMaterial = NATIVE_GLASS && !reduceTransparency;
  const surface = nativeMaterial ? (
    <GlassView
      glassEffectStyle="regular"
      colorScheme="dark"
      tintColor={fill}
      style={[
        { ...surfaceStyle, backgroundColor: 'transparent' },
        shadow ? undefined : (style as object),
      ]}
    >
      {inner}
    </GlassView>
  ) : blurred ? (
    <BlurView
      intensity={intensity}
      tint={tint}
      style={[surfaceStyle, shadow ? undefined : (style as object)]}
    >
      {inner}
    </BlurView>
  ) : (
    <View style={[surfaceStyle, shadow ? undefined : (style as object)]}>{inner}</View>
  );
  // iOS clips shadows on the blurred view, so the shadow lives on a wrapper.
  if (!shadow) return surface;
  return <View style={[{ borderRadius: r }, GLASS_SHADOW, style as object]}>{surface}</View>;
}

/**
 * Shared scroll offset for the floating chrome. The app shell supplies one so
 * the tab bar can react to the screen's scroll; standalone use falls back to a
 * local value.
 */
export const ChromeScrollContext = createContext<AnimatedValue | null>(null);

export function Screen({
  children,
  refreshing,
  onRefresh,
  header,
  footer,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Floating bar over the scroll content (greeting, bell, back). */
  header?: ReactNode;
  /** Sticky bottom bar — the one-hand (thumb-zone) primary action lives here. */
  footer?: ReactNode;
}) {
  const t = useAppTheme();
  const sharedScroll = useContext(ChromeScrollContext);
  const ownScroll = useRef(new Animated.Value(0)).current;
  const scrollY = sharedScroll ?? ownScroll;
  const [headerHeight, setHeaderHeight] = useState(0);
  // The edge band only appears once content actually moves under the chrome.
  const topFade = scrollY.interpolate({
    inputRange: [0, 24],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  // Transparent on purpose: the ambient backdrop is the z0 the header and
  // footer chrome refract. Painting t.colors.bg here makes every blur a no-op.
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <Animated.ScrollView
        style={{ flex: 1 }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        // Header floats; content scrolls beneath it with clearance for both it
        // and the floating tab bar.
        contentContainerStyle={{
          padding: t.space.md,
          paddingTop: headerHeight + t.space.md,
          gap: t.space.sm,
          paddingBottom: 96,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={t.colors.accent} />
          ) : undefined
        }
      >
        {children}
      </Animated.ScrollView>
      {/* Scroll edge effect: content fades where it meets the header. */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: headerHeight,
          left: 0,
          right: 0,
          height: 20,
          opacity: topFade,
        }}
      >
        <LinearGradient
          colors={[GLASS.scrollFade, GLASS.scrollFadeClear]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {/* ...and where it slides under the floating tab bar / footer. Wrapped in
          a pointer-transparent View: as a scroll-view sibling, the gradient
          itself would swallow taps in the bottom band. */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 96 }}
      >
        <LinearGradient
          colors={[GLASS.scrollFadeClear, GLASS.scrollFade]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      {header ? (
        <View
          style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 }}
          onLayout={(e: { nativeEvent: { layout: { height: number } } }) =>
            setHeaderHeight(e.nativeEvent.layout.height)
          }
        >
          {header}
        </View>
      ) : null}
      {footer ? (
        <Glass
          intensity={GLASS.chromeIntensity}
          shadow
          style={{ marginHorizontal: t.space.sm, marginBottom: t.space.sm }}
        >
          <View style={{ padding: t.space.sm }}>{footer}</View>
        </Glass>
      ) : null}
    </View>
  );
}

/** Screen header: title on the left, actions (bell) on the right. */
export function ScreenHeader({
  title,
  subtitle,
  right,
  onBack,
  backLabel = 'Back',
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
}) {
  const t = useAppTheme();
  return (
    <View style={{ paddingHorizontal: t.space.sm, paddingTop: t.space.xs, paddingBottom: t.space.xs }}>
      {/* Flush thin material — no cast. Only the tab bar/footer float. */}
      <Glass>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.space.sm,
            paddingHorizontal: t.space.sm,
            paddingVertical: t.space.xs,
          }}
        >
          {onBack ? <IconButton icon="arrow-left" label={backLabel} onPress={onBack} /> : null}
          <View style={{ flex: 1, gap: 2, paddingLeft: onBack ? 0 : t.space.xs }}>
            <Text style={{ color: t.colors.textStrong, fontSize: TYPE.title, fontWeight: '800' }} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={{ color: t.colors.textMuted, fontSize: TYPE.caption }} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {right}
        </View>
      </Glass>
    </View>
  );
}

/** Icon button with an optional count badge (bell / back). */
export function IconButton({
  icon,
  label,
  onPress,
  badge,
  testID,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  onPress: () => void;
  badge?: number;
  /** Stable selector for UI automation (RN testID → Android resource-id). */
  testID?: string;
}) {
  const t = useAppTheme();
  const { reduceTransparency } = useGlassA11y();
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} unread` : label}
      style={{
        minWidth: MIN_TAP,
        minHeight: MIN_TAP,
        borderRadius: t.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: reduceTransparency ? t.colors.surfaceHigh : GLASS.fillStrong,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: GLASS.edge,
      }}
    >
      <Feather name={icon} size={20} color={t.colors.text} />
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            minWidth: 16,
            height: 16,
            borderRadius: t.radius.full,
            paddingHorizontal: t.space['2xs'],
            backgroundColor: t.colors.danger,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* bg-on-danger, not white: white on #f87171 is 2.8:1 (fails AA). */}
          <Text style={{ color: t.colors.bg, fontSize: 9, fontWeight: '800' }}>{badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

/** Big-number stat tile — the three numbers a rider checks between runs. */
export function StatTile({
  label,
  value,
  tone = 'default',
  icon,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'accent';
  icon?: React.ComponentProps<typeof Feather>['name'];
}) {
  const t = useAppTheme();
  const { reduceTransparency } = useGlassA11y();
  const accent = tone === 'accent';
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: reduceTransparency ? t.colors.surfaceHigh : GLASS.fill,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: GLASS.edgeSoft,
        borderRadius: t.radius.md,
        borderCurve: 'continuous',
        padding: t.space.sm,
        gap: 6,
        minHeight: 74,
        justifyContent: 'space-between',
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {icon ? <Feather name={icon} size={12} color={accent ? t.colors.accent : t.colors.textMuted} /> : null}
        <Text
          numberOfLines={2}
          style={{
            color: t.colors.textMuted,
            fontSize: 10,
            lineHeight: 12,
            fontWeight: '700',
            letterSpacing: 0.5,
            textTransform: 'uppercase',
            flexShrink: 1,
          }}
        >
          {label}
        </Text>
      </View>
      <Text
        style={{
          color: accent ? t.colors.accent : t.colors.textStrong,
          fontSize: 20,
          fontWeight: '800',
          letterSpacing: -0.2,
        }}
        numberOfLines={1}
        // Money must never ellipsize: shrink to fit instead of truncating.
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Pushed-surface presentation: a sheet that rises from the bottom edge with a
 * glass top. Keeps the "task in front of you" feel without a navigator dep.
 */
export function Sheet({ children }: { children: ReactNode }) {
  const t = useAppTheme();
  const { reduceMotion } = useGlassA11y();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    Animated.timing(progress, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [progress, reduceMotion]);
  return (
    <Animated.View
      style={{
        flex: 1,
        opacity: progress,
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) as number },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Thin progress bar (offer countdown, delivery progress). */
export function ProgressBar({
  ratio,
  tone = 'accent',
  label,
}: {
  ratio: number;
  tone?: 'accent' | 'warning' | 'danger';
  /** What the bar measures — the role alone announces no value (WCAG 4.1.2). */
  label?: string;
}) {
  const t = useAppTheme();
  const clamped = Math.max(0, Math.min(1, ratio));
  const percent = Math.round(clamped * 100);
  const color =
    tone === 'danger' ? t.colors.statusError : tone === 'warning' ? t.colors.statusWarning : t.colors.accent;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.border, overflow: 'hidden' }}
    >
      <View style={{ width: `${percent}%`, height: 4, backgroundColor: color }} />
    </View>
  );
}

export function Card({
  children,
  tone = 'default',
  glass = false,
}: {
  children: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'error' | 'info';
  /** Hero surfaces opt into real blur; ordinary cards stay translucent. */
  glass?: boolean;
}) {
  const t = useAppTheme();
  const { reduceTransparency } = useGlassA11y();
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
  const padding = { padding: t.space.md, gap: t.space.xs } as const;
  if (glass) {
    // Inline cards carry text and scroll under the chrome, so they get the
    // translucent film + specular rim but never a backdrop blur: the material
    // hierarchy reserves refraction for floating chrome (Apple HIG).
    const glassFill =
      tone === 'info'
        ? GLASS.accentFill
        : tone === 'error'
          ? GLASS.dangerFill
          : tone === 'warning'
            ? GLASS.warningFill
            : GLASS.cardFill;
    return (
      <View
        style={{
          backgroundColor: reduceTransparency ? surface : glassFill,
          borderColor: GLASS.edgeSoft,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: t.radius.lg,
          borderCurve: 'continuous',
          overflow: 'hidden',
          ...padding,
        }}
      >
        <SpecularHighlight />
        {children}
      </View>
    );
  }
  return (
    <View
      style={{
        backgroundColor: surface,
        borderColor: GLASS.edgeSoft,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: t.radius.lg,
        borderCurve: 'continuous',
        ...padding,
      }}
    >
      {children}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const t = useAppTheme();
  const label = (
    <Text
      style={{
        color: t.colors.textSecondary,
        fontWeight: '800',
        fontSize: TYPE.section,
        letterSpacing: 0.8,
        textTransform: 'uppercase',
        flex: 1,
      }}
    >
      {children}
    </Text>
  );
  if (!right) return label;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {label}
      {right}
    </View>
  );
}

export function Body({ children, muted, strong }: { children: ReactNode; muted?: boolean; strong?: boolean }) {
  const t = useAppTheme();
  return (
    <Text
      style={{
        color: muted ? t.colors.textMuted : t.colors.text,
        fontWeight: strong ? '700' : '400',
        fontSize: TYPE.body,
        lineHeight: 20,
      }}
    >
      {children}
    </Text>
  );
}

export function Big({
  children,
  tone = 'text',
  size = 'title',
}: {
  children: ReactNode;
  tone?: 'text' | 'accent' | 'danger';
  size?: 'title' | 'hero';
}) {
  const t = useAppTheme();
  const color = tone === 'accent' ? t.colors.accent : tone === 'danger' ? t.colors.statusError : t.colors.textStrong;
  return (
    <Text style={{ color, fontSize: size === 'hero' ? TYPE.hero : TYPE.title, fontWeight: '800', letterSpacing: -0.3 }}>
      {children}
    </Text>
  );
}

export function StatusChip({ label, tone }: { label: string; tone: 'success' | 'warning' | 'error' | 'info' }) {
  const t = useAppTheme();
  const { reduceTransparency } = useGlassA11y();
  const color =
    tone === 'success'
      ? t.colors.statusSuccess
      : tone === 'warning'
        ? t.colors.statusWarning
        : tone === 'error'
          ? t.colors.statusError
          : t.colors.statusInfo;
  // Flat by design: chips sit inside glass cards, and glass-on-glass blur is
  // both illegible and a GPU-budget breach (components.css rules 5 and 7).
  return (
    <View
      style={{
        borderRadius: t.radius.full,
        backgroundColor: reduceTransparency ? t.colors.surfaceHigh : GLASS.fillStrong,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: GLASS.edgeSoft,
      }}
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 5,
        }}
      >
        <View style={{ width: 8, height: 8, borderRadius: t.radius.full, backgroundColor: color }} />
        <Text style={{ color, fontSize: TYPE.caption, fontWeight: '700' }}>{label}</Text>
      </View>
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
  icon,
  size = 'md',
  accessibilityHint,
  testID,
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
  icon?: React.ComponentProps<typeof Feather>['name'];
  /** lg = the one thumb-zone action on a screen (footer, empty states). */
  size?: 'md' | 'lg';
  accessibilityHint?: string;
  /** Stable selector for UI automation (RN testID → Android resource-id). */
  testID?: string;
}) {
  const t = useAppTheme();
  const { reduceTransparency, reduceMotion } = useGlassA11y();
  const bg =
    tone === 'danger'
      ? t.colors.danger
      : tone === 'warning'
        ? t.colors.statusWarning
        : tone === 'neutral'
          ? reduceTransparency
            ? t.colors.surfaceHigh
            : GLASS.fillStrong
          : t.colors.accent;
  const fg =
    tone === 'neutral' ? t.colors.text : tone === 'warning' ? t.colors.bg : t.colors.textOnAccent;
  const blocked = Boolean(disabled) || Boolean(loading);
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number) => {
    if (reduceMotion) return;
    Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  };
  const height = size === 'lg' ? 56 : MIN_TAP;
  return (
    // Stretch, never grow: in a column an ActionButton is a full-width key; in
    // a Row, Row wraps it in a flex:1 cell so buttons split the width evenly.
    <Animated.View style={{ alignSelf: 'stretch', transform: [{ scale }] }}>
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      onPressIn={() => press(0.97)}
      onPressOut={() => press(1)}
      disabled={blocked}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: blocked, busy: Boolean(loading) }}
      style={{
        minHeight: height,
        backgroundColor: bg,
        opacity: blocked ? 0.45 : 1,
        borderRadius: t.radius.full,
        borderWidth: StyleSheet.hairlineWidth,
        // Every tone keeps a perimeter rim: a flat tint alone reads as a
        // sticker, not a glass key.
        borderColor: GLASS.edge,
        paddingHorizontal: t.space.md,
        paddingVertical: t.space.sm,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        overflow: 'hidden',
      }}
    >
      {/* Gloss: specular top falloff so the button reads as a physical key. */}
      {tone === 'neutral' || reduceTransparency ? null : (
        <LinearGradient
          colors={[...GLASS.gloss]}
          locations={[0, 0.5]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Feather name={icon} size={size === 'lg' ? 18 : 16} color={fg} />
      ) : null}
      <Text style={{ color: fg, fontWeight: '800', fontSize: size === 'lg' ? 17 : 16 }}>
        {loading ? 'Working…' : label}
      </Text>
      {sublabel ? <Text style={{ color: fg, fontSize: 11, opacity: 0.85 }}>{sublabel}</Text> : null}
    </TouchableOpacity>
    </Animated.View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  const t = useAppTheme();
  // Buttons in a row split the width evenly; anything else (chips, tiles that
  // manage their own flex) keeps its intrinsic size.
  return (
    <View style={{ flexDirection: 'row', gap: t.space.xs, alignItems: 'stretch' }}>
      {Children.map(children, (child) =>
        isValidElement(child) && child.type === ActionButton ? (
          <View style={{ flex: 1 }}>{child}</View>
        ) : (
          child
        ),
      )}
    </View>
  );
}

export function KeyValue({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'muted' | 'accent' | 'danger' | 'warning' | 'success';
}) {
  const t = useAppTheme();
  const color =
    tone === 'muted'
      ? t.colors.textMuted
      : tone === 'accent'
        ? t.colors.accent
        : tone === 'danger'
          ? t.colors.statusError
          : tone === 'warning'
            ? t.colors.statusWarning
            : tone === 'success'
              ? t.colors.statusSuccess
              : t.colors.textStrong;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.space.sm, paddingVertical: 2 }}>
      <Text style={{ color: t.colors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color, fontSize: 13.5, fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Settings/inbox-style row: leading icon, title + subtitle, trailing value or
 * chevron. One visual grammar for everything that is "a line you can tap".
 */
export function ListRow({
  icon,
  title,
  subtitle,
  right,
  tone = 'default',
  onPress,
  accessibilityLabel,
  badge,
  titleLines,
}: {
  icon?: React.ComponentProps<typeof Feather>['name'];
  title: string;
  subtitle?: string;
  right?: string;
  tone?: 'default' | 'accent' | 'danger' | 'warning' | 'success' | 'muted';
  onPress?: () => void;
  /** Overrides the composed label when title/subtitle alone are not enough. */
  accessibilityLabel?: string;
  /** Small unread/new dot on the trailing edge. */
  badge?: boolean;
  /** Title lines before truncation — default 1; 2 for long status labels. */
  titleLines?: number;
}) {
  const t = useAppTheme();
  const tint =
    tone === 'accent'
      ? t.colors.accent
      : tone === 'danger'
        ? t.colors.statusError
        : tone === 'warning'
          ? t.colors.statusWarning
          : tone === 'success'
            ? t.colors.statusSuccess
            : t.colors.textMuted;
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: MIN_TAP }}>
      {icon ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 34,
            height: 34,
            borderRadius: t.radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: GLASS.fillStrong,
          }}
        >
          <Feather name={icon} size={16} color={tint} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ color: t.colors.textStrong, fontSize: 14.5, fontWeight: '700' }} numberOfLines={titleLines ?? 1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ color: t.colors.textMuted, fontSize: 12.5 }} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.accent }} /> : null}
      {right ? (
        <Text style={{ color: tint === t.colors.textMuted ? t.colors.textStrong : tint, fontSize: 14, fontWeight: '800' }}>
          {right}
        </Text>
      ) : null}
      {onPress ? <Feather name="chevron-right" size={18} color={t.colors.textDisabled} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle, right].filter(Boolean).join('. ')}
    >
      {content}
    </TouchableOpacity>
  );
}

/** Hairline separator for list cards. */
export function Divider() {
  const t = useAppTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border, marginVertical: 2 }} />;
}

export function EmptyState({
  title,
  hint,
  icon,
  action,
}: {
  title: string;
  hint: string;
  icon?: React.ComponentProps<typeof Feather>['name'];
  action?: ReactNode;
}) {
  const t = useAppTheme();
  const { reduceTransparency } = useGlassA11y();
  return (
    <View style={{ alignItems: 'center', paddingVertical: t.space.xl, paddingHorizontal: t.space.lg, gap: t.space.sm }}>
      {icon ? (
        // Flat fill, not glass: this is content-layer decoration, and Apple's
        // rule is glass only in the functional layer.
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: reduceTransparency ? t.colors.surfaceHigh : GLASS.accentFill,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: GLASS.accentEdge,
            marginBottom: t.space['2xs'],
          }}
        >
          <Feather name={icon} size={26} color={t.colors.accent} />
        </View>
      ) : null}
      <Text style={{ color: t.colors.textStrong, fontWeight: '800', fontSize: 19, textAlign: 'center' }}>{title}</Text>
      <Text style={{ color: t.colors.textMuted, fontSize: TYPE.body, textAlign: 'center', lineHeight: 20 }}>
        {hint}
      </Text>
      {action ? <View style={{ alignSelf: 'stretch', marginTop: t.space.xs }}>{action}</View> : null}
    </View>
  );
}

/** Error surface: what happened + what is safe + what to do next. Announced. */
export function ErrorBanner({
  title,
  safe,
  next,
  onRetry,
  retryLabel = 'Retry',
  retryAccessibilityHint = 'Retries the last safe action',
}: {
  title: string;
  safe: string;
  next: string;
  /** Present only when retrying the same request can actually help. */
  onRetry?: () => void;
  retryLabel?: string;
  retryAccessibilityHint?: string;
}) {
  const t = useAppTheme();
  // accessibilityLiveRegion is Android-only; iOS needs an explicit announce.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(`${title}. ${safe}. ${next}`);
  }, [title, safe, next]);
  return (
    <Glass tone="danger" intensity={GLASS.surfaceIntensity}>
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{
        padding: t.space.sm,
        gap: 2,
      }}
    >
      <Text style={{ color: t.colors.statusError, fontWeight: '800', fontSize: 14 }}>{title}</Text>
      <Text style={{ color: t.colors.textSecondary, fontSize: 12 }}>{safe}</Text>
      <Text style={{ color: t.colors.text, fontSize: 13, fontWeight: '600' }}>{next}</Text>
      {onRetry ? (
        <ActionButton
          label={retryLabel}
          tone="neutral"
          onPress={onRetry}
          accessibilityHint={retryAccessibilityHint}
        />
      ) : null}
    </View>
    </Glass>
  );
}

export function LabeledInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  id,
  testID,
  hint,
  disabled = false,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  id?: string;
  /** Stable selector for UI automation (RN testID → Android resource-id). */
  testID?: string;
  /** Validation copy, announced with the field instead of floating loose. */
  hint?: string;
  /** Prevent edits while a persisted operation is awaiting reconciliation. */
  disabled?: boolean;
}) {
  const t = useAppTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.colors.textSecondary, fontWeight: '600', fontSize: 13 }}>{label}</Text>
      <TextInput
        nativeID={id}
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        editable={!disabled}
        accessibilityState={{ disabled }}
        placeholder={placeholder}
        placeholderTextColor={t.colors.textMuted}
        secureTextEntry={secureTextEntry}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        accessibilityHint={hint}
        style={{
          minHeight: MIN_TAP,
          borderWidth: 1,
          borderColor: t.colors.borderStrong,
          borderRadius: t.radius.md,
          paddingHorizontal: t.space.sm,
          paddingVertical: t.space.xs,
          color: t.colors.text,
          backgroundColor: t.colors.bgRaised,
          opacity: disabled ? 0.55 : 1,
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

/**
 * Settings row: label + optional hint + a switch. Touch target is the whole
 * row (MIN_TAP) so a gloved rider toggles without hunting for the thumb.
 * Custom track instead of RN Switch: consistent on both platforms.
 */
export function SettingsToggle({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const t = useAppTheme();
  return (
    <TouchableOpacity
      onPress={() => !disabled && onChange(!value)}
      activeOpacity={0.8}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.sm,
        minHeight: MIN_TAP,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ color: t.colors.textStrong, fontSize: 14.5, fontWeight: '600' }}>{label}</Text>
        {hint ? (
          <Text style={{ color: t.colors.textMuted, fontSize: 12.5 }}>{hint}</Text>
        ) : null}
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: 46,
          height: 28,
          borderRadius: t.radius.full,
          backgroundColor: value ? t.colors.accent : t.colors.borderStrong,
          padding: 3,
          alignItems: value ? 'flex-end' : 'flex-start',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: t.radius.full,
            backgroundColor: t.colors.textStrong,
          }}
        />
      </View>
    </TouchableOpacity>
  );
}

/** Skeleton block for loading states (no fake data — shape only, no animation). */
export function Skeleton({ width = '100%', height = 16 }: { width?: number | string; height?: number }) {
  const t = useAppTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: width as number,
        height,
        borderRadius: t.radius.sm,
        backgroundColor: t.colors.borderStrong,
      }}
    />
  );
}

/** Screen loading skeleton for Profile: header + section blocks. */
export function ProfileSkeleton({ loadingLabel = 'Loading profile' }: { loadingLabel?: string }) {
  const t = useAppTheme();
  return (
    <View style={{ gap: t.space.md }} accessibilityRole="progressbar" accessibilityLabel={loadingLabel}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <Skeleton width={52} height={52} />
          <View style={{ flex: 1, gap: t.space['2xs'] }}>
            <Skeleton width="60%" height={18} />
            <Skeleton width="40%" height={14} />
          </View>
        </View>
      </Card>
      <Card>
        <View style={{ gap: t.space.xs }}>
          <Skeleton width="35%" height={12} />
          <Skeleton height={14} />
          <Skeleton height={14} />
        </View>
      </Card>
      <Card>
        <View style={{ gap: t.space.xs }}>
          <Skeleton width="35%" height={12} />
          <Skeleton height={14} />
          <Skeleton height={14} />
        </View>
      </Card>
    </View>
  );
}

/**
 * Accessible confirmation dialog. In-app (not Alert) so it renders in
 * screenshots and Maestro view hierarchies with stable testIDs.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive,
  onConfirm,
  onCancel,
  testID,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}) {
  const t = useAppTheme();
  // Modal (not absolute overlay): a dialog inside a ScrollView would position
  // against scroll content and render off-screen when the list is scrolled.
  return (
    <Modal visible={visible} transparent animationType="fade">
    <View
      testID={testID}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        padding: t.space.lg,
      }}
    >
      <View
        accessibilityRole="alert"
        accessibilityViewIsModal
        style={{
          width: '100%',
          maxWidth: 340,
          backgroundColor: t.colors.surfaceHigh,
          borderRadius: t.radius.lg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: t.colors.borderStrong,
          padding: t.space.md,
          gap: t.space.sm,
        }}
      >
        <Text style={{ color: t.colors.textStrong, fontSize: 16, fontWeight: '800' }}>{title}</Text>
        {message ? (
          <Text style={{ color: t.colors.textMuted, fontSize: 13.5 }}>{message}</Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: t.space.xs, marginTop: t.space['2xs'] }}>
          <View style={{ flex: 1 }}>
            <ActionButton label={cancelLabel} tone="neutral" onPress={onCancel} testID="dialog-cancel" />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              label={confirmLabel}
              tone={destructive ? 'danger' : 'primary'}
              onPress={onConfirm}
              testID="dialog-confirm"
            />
          </View>
        </View>
      </View>
    </View>
    </Modal>
  );
}
