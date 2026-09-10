import React, { useRef, useEffect } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useToast, type ToastKind, type ToastItem } from '../state/ToastProvider';

export { toast } from '../state/ToastProvider';
export type { ToastKind, ToastItem } from '../state/ToastProvider';

const KIND_ICON: Record<ToastKind, keyof typeof Feather.glyphMap> = {
  success: 'check-circle',
  info: 'info',
  warning: 'alert-triangle',
  error: 'x-circle',
};

// ponytail: inline token lookup — avoids module-level constant that can't access theme
const kindColor = (colors: ReturnType<typeof useTheme>['colors'], kind: ToastKind) =>
  ({ success: colors.statusSuccess, info: colors.statusInfo, warning: colors.statusWarning, error: colors.statusError })[kind];

function ToastRow({ item, onDismiss }: { item: ToastItem; onDismiss: (id: string) => void }) {
  const { colors } = useTheme();
  const A = Animated as any;
  const slide = useRef<any>(new A.Value(-120)).current;

  useEffect(() => {
    A.spring(slide, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start();
    const timer = setTimeout(() => onDismiss(item.id), item.durationMs);
    return () => clearTimeout(timer);
  }, []);

  const dismiss = () => {
    A.timing(slide, { toValue: -120, duration: 200, useNativeDriver: true }).start(() => onDismiss(item.id));
  };

  return (
    <Animated.View style={[styles.toast, { transform: [{ translateY: slide }], backgroundColor: colors.surfaceHighest, borderColor: colors.border, shadowColor: colors.shadow }]}>
      <Feather name={KIND_ICON[item.kind]} size={18} color={kindColor(colors, item.kind)} />
      <View style={styles.toastBody}>
        <Text style={[styles.toastTitle, { color: colors.text }]}>{item.title}</Text>
        {item.body ? <Text style={[styles.toastBody2, { color: colors.textMuted }]}>{item.body}</Text> : null}
      </View>
      <TouchableOpacity onPress={dismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Feather name="x" size={14} color={colors.textMuted} />
      </TouchableOpacity>
    </Animated.View>
  );
}

export function ToastContainer() {
  const { toasts, dismiss } = useToast();
  return (
    <View style={styles.container} pointerEvents="none">
      {toasts.map((t) => (
        <ToastRow key={t.id} item={t} onDismiss={dismiss} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'absolute', top: 60, left: 0, right: 0, zIndex: 9999, gap: 8, paddingHorizontal: 12 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, shadowOpacity: 0.1, shadowRadius: 4, elevation: 4 },
  toastBody: { flex: 1 },
  toastTitle: { fontSize: 14, fontWeight: '600' },
  toastBody2: { fontSize: 12, marginTop: 2 },
});
