import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';

export interface DialogAction {
  label: string;
  kind: 'primary' | 'secondary' | 'destructive';
  /** Return a promise to keep the dialog open (spinner via `loading`) until it settles; the caller closes. */
  onPress: () => void | Promise<void>;
}

interface DialogModalProps {
  visible: boolean;
  title: string;
  body?: string;
  actions: DialogAction[];
  onClose: () => void;
  loading?: boolean;
}

// ponytail: theme-resolved at render, not hardcoded hex
const btnStyle = (colors: ReturnType<typeof useTheme>['colors'], kind: DialogAction['kind']) =>
  ({ primary: { bg: colors.accent, text: colors.textOnAccentPrimary }, secondary: { bg: 'transparent', text: colors.textMuted }, destructive: { bg: colors.danger, text: colors.textOnError } })[kind];

export function DialogModal({ visible, title, body, actions, onClose, loading }: DialogModalProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={loading ? undefined : onClose} aria-modal="true">
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]} accessibilityViewIsModal>
        <View style={[styles.panel, { backgroundColor: colors.surfaceHighest, borderColor: colors.border, borderRadius: radius.lg, padding: space.lg }]}>
          <View style={[styles.header, { marginBottom: space.sm }]}>
            <Text style={[type.section, styles.title, { color: colors.text }]}>{title}</Text>
            {loading ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={t('dialog.close')}
              >
                <Feather name="x" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          {body ? <Text style={[type.body, { color: colors.textMuted, marginBottom: space.md }]}>{body}</Text> : null}
          <View style={[styles.actions, { gap: space.xs + 2 }]}>
            {actions.map((a) => {
              const s = btnStyle(colors, a.kind);
              return (
                <TouchableOpacity
                  key={a.label}
                  // Stable id: a dialog action's label often equals an
                  // accessibilityLabel already used behind the modal (e.g.
                  // CartScreen's "Clear cart" row) — text matching is ambiguous.
                  testID={`dialog-${a.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`}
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
                  <Text style={[type.label, { color: s.text }]}>{a.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  panel: { borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  title: { flex: 1 },
  closeBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginTop: -12, marginRight: -12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  btn: { minHeight: MIN_TAP_TARGET, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  btnDisabled: { opacity: DISABLED_OPACITY },
});
