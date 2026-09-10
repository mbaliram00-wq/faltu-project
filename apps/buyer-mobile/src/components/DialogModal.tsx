import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';

export interface DialogAction {
  label: string;
  kind: 'primary' | 'secondary' | 'destructive';
  onPress: () => void;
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
  ({ primary: { bg: colors.accent, text: colors.textOnAccent }, secondary: { bg: 'transparent', text: colors.textMuted }, destructive: { bg: colors.danger, text: colors.textOnAccent } })[kind];

export function DialogModal({ visible, title, body, actions, onClose, loading }: DialogModalProps) {
  const { colors } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={loading ? undefined : onClose} aria-modal="true">
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]}>
        <View style={[styles.panel, { backgroundColor: colors.surfaceHighest, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            {loading ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Feather name="x" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          {body ? <Text style={[styles.body, { color: colors.textMuted }]}>{body}</Text> : null}
          <View style={styles.actions}>
            {actions.map((a) => {
              const s = btnStyle(colors, a.kind);
              return (
                <TouchableOpacity
                  key={a.label}
                  style={[styles.btn, { backgroundColor: s.bg, borderColor: colors.border }, loading && styles.btnDisabled]}
                  onPress={() => { a.onPress(); onClose(); }}
                  disabled={loading}
                >
                  <Text style={[styles.btnText, { color: s.text }]}>{a.label}</Text>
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
  panel: { borderRadius: 14, padding: 20, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 },
  title: { fontSize: 17, fontWeight: '700', flex: 1 },
  body: { fontSize: 14, lineHeight: 20, marginBottom: 16 },
  actions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  btn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
  btnDisabled: { opacity: DISABLED_OPACITY },
  btnText: { fontSize: 14, fontWeight: '600' },
});
