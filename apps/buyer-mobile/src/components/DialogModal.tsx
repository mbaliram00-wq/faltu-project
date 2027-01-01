import React, { useRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  findNodeHandle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { MIN_TAP_TARGET, type } from '../theme/type';

export interface DialogAction {
  label: string;
  kind: 'primary' | 'secondary' | 'destructive';
  /** Return a promise to keep the dialog open (spinner via `loading`) until it settles; the caller closes. */
  onPress: () => void | Promise<void>;
  /** Stable e2e id; defaults to a slug of the label. */
  testID?: string;
}

interface DialogModalProps {
  visible: boolean;
  title: string;
  body?: string;
  actions: DialogAction[];
  onClose: () => void;
  loading?: boolean;
  /** Stack actions vertically (e.g. long reason pickers). */
  stacked?: boolean;
}

// ponytail: theme-resolved at render, not hardcoded hex
const btnStyle = (colors: ReturnType<typeof useTheme>['colors'], kind: DialogAction['kind']) =>
  ({ primary: { bg: colors.accent, text: colors.textOnAccentPrimary }, secondary: { bg: 'transparent', text: colors.textMuted }, destructive: { bg: colors.danger, text: colors.textOnError } })[kind];

export function DialogModal({ visible, title, body, actions, onClose, loading, stacked }: DialogModalProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const reduceMotion = useReducedMotion();
  const titleRef = useRef<Text>(null);

  const focusTitle = () => {
    const node = typeof findNodeHandle === 'function' ? findNodeHandle(titleRef.current) : null;
    if (node != null && typeof AccessibilityInfo?.setAccessibilityFocus === 'function') {
      AccessibilityInfo.setAccessibilityFocus(node);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={loading ? undefined : onClose}
      onShow={focusTitle}
    >
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]} accessibilityViewIsModal>
        <View
          style={[styles.panel, { backgroundColor: colors.surfaceHighest, borderColor: colors.border, borderRadius: radius.lg, padding: space.lg }]}
          accessibilityRole="alert"
        >
          <ScrollView bounces={false} contentContainerStyle={{ gap: space.sm }} keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <Text ref={titleRef} style={[type.section, styles.title, { color: colors.text }]} accessibilityRole="header">
                {title}
              </Text>
              {loading ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeBtn}
                  accessibilityRole="button"
                  accessibilityLabel={t('dialog.close')}
                >
                  <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
                </TouchableOpacity>
              )}
            </View>
            {body ? <Text style={[type.body, { color: colors.textMuted }]}>{body}</Text> : null}
            <View style={[styles.actions, stacked && styles.actionsStacked, { gap: space.xs + 2 }]}>
              {actions.map((a) => {
                const s = btnStyle(colors, a.kind);
                return (
                  <TouchableOpacity
                    key={a.label}
                    // Stable id: a dialog action's label often equals an
                    // accessibilityLabel already used behind the modal (e.g.
                    // CartScreen's "Clear cart" row) — text matching is ambiguous.
                    testID={a.testID ?? `dialog-${a.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`}
                    style={[
                      styles.btn,
                      {
                        backgroundColor: s.bg,
                        borderColor: a.kind === 'secondary' ? colors.border : 'transparent',
                        borderRadius: radius.sm,
                        paddingHorizontal: space.md,
                      },
                      loading && styles.btnDisabled,
                    ]}
                    onPress={() => {
                      const out = a.onPress();
                      // sync actions close as before; async actions close themselves when settled
                      if (!(out instanceof Promise)) onClose();
                    }}
                    disabled={loading}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    accessibilityState={{ disabled: Boolean(loading) }}
                  >
                    <Text style={[type.label, { color: s.text, textAlign: 'center' }]}>{a.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  panel: { borderWidth: 1, maxHeight: '85%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  title: { flex: 1 },
  closeBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginTop: -12, marginRight: -12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  actionsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  btn: { minHeight: MIN_TAP_TARGET, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  btnDisabled: { opacity: DISABLED_OPACITY },
});
