import React, { useRef, useEffect } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { type } from '../theme/type';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useToast, type ToastKind, type ToastItem } from '../state/ToastProvider';

export { toast } from '../state/ToastProvider';
export type { ToastKind, ToastItem } from '../state/ToastProvider';

const KIND_ICON: Record<ToastKind, keyof typeof Feather.glyphMap> = {
  success: 'check-circle',
  info: 'info',
  warning: 'alert-triangle',
  error: 'x-circle',
};

export function toastA11y(kind: ToastKind) {
  const urgent = kind === 'error' || kind === 'warning';
  return {
    accessibilityRole: urgent ? ('alert' as const) : ('text' as const),
    accessibilityLiveRegion: urgent ? ('assertive' as const) : ('polite' as const),
  };
}

// ponytail: inline token lookup — avoids module-level constant that can't access theme
const kindColor = (colors: ReturnType<typeof useTheme>['colors'], kind: ToastKind) =>
  ({ success: colors.statusSuccess, info: colors.statusInfo, warning: colors.statusWarning, error: colors.statusError })[kind];

function ToastRow({ item, onDismiss }: { item: ToastItem; onDismiss: (id: string) => void }) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const reduceMotion = useReducedMotion();
  const A = Animated as any;
  const slide = useRef<any>(new A.Value(reduceMotion ? 0 : -120)).current;

  useEffect(() => {
    if (reduceMotion) {
      slide.setValue(0);
    } else {
      A.spring(slide, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start();
    }
    const timer = setTimeout(() => onDismiss(item.id), item.durationMs);
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  const dismiss = () => {
    if (reduceMotion) {
      onDismiss(item.id);
      return;
    }
    A.timing(slide, { toValue: -120, duration: 200, useNativeDriver: true }).start(() => onDismiss(item.id));
  };

  return (
    <Animated.View
      style={[
        styles.toast,
        {
          transform: [{ translateY: slide }],
          backgroundColor: colors.surfaceHighest,
          borderColor: colors.border,
          shadowColor: colors.shadow,
          borderRadius: radius.md,
          padding: space.sm,
          gap: space.xs + 2,
        },
      ]}
      {...toastA11y(item.kind)}
    >
      <Feather name={KIND_ICON[item.kind]} size={18} color={kindColor(colors, item.kind)}  importantForAccessibility="no" />
      <View style={styles.toastBody}>
        <Text style={[type.label, { color: colors.text }]}>{item.title}</Text>
        {item.body ? <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>{item.body}</Text> : null}
      </View>
      <TouchableOpacity
        onPress={dismiss}
        style={styles.dismiss}
        accessibilityRole="button"
        accessibilityLabel={t('toast.dismiss')}
      >
        <Feather name="x" size={14} color={colors.textMuted}  importantForAccessibility="no" />
      </TouchableOpacity>
    </Animated.View>
  );
}

export function ToastContainer() {
  const { toasts, dismiss } = useToast();
  const { z, space } = useTheme();
  return (
    <View
      style={[styles.container, { top: 8, zIndex: z.toast, gap: space.xs, paddingHorizontal: space.sm }]}
      pointerEvents="box-none"
    >
      {toasts.map((t) => (
        <ToastRow key={t.id} item={t} onDismiss={dismiss} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'absolute', left: 0, right: 0 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  toastBody: { flex: 1 },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
});
