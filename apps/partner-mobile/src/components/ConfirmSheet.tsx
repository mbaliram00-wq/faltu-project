/**
 * ConfirmSheet — confirmation friction for merchant actions that affect a
 * live order or the catalogue.
 *
 * Shows TARGET → CURRENT STATE → PROPOSED → CONSEQUENCE, then requires an
 * explicit confirmation. The sheet does not claim success before the server
 * does: it stays open through the request and reports the real outcome, with
 * an unknown outcome stated as unknown.
 */
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { ActionImpact } from '../lib/action-safety';
import { t } from '../lib/strings';
import { toneColors } from './ui';

export type OutcomeKind = 'success' | 'error' | 'unknown';

export interface ActionOutcome {
  kind: OutcomeKind;
  message: string;
  reference?: string | null;
}

export interface ConfirmTarget {
  label: string;
  value: string;
  currentState?: string;
  proposed?: string;
}

export function ConfirmSheet({
  visible,
  impact,
  target,
  busy,
  outcome,
  theme,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  impact: ActionImpact | null;
  target: ConfirmTarget | null;
  busy: boolean;
  outcome: ActionOutcome | null;
  theme: FaltuTheme;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!impact || !target) return null;

  const destructive = impact.tone === 'destructive';
  const confirmTone = destructive ? toneColors('error', theme.colors) : toneColors('accent', theme.colors);
  const outcomeTone =
    outcome?.kind === 'success'
      ? toneColors('success', theme.colors)
      : outcome?.kind === 'error'
        ? toneColors('error', theme.colors)
        : toneColors('warning', theme.colors);
  const outcomeIcon: React.ComponentProps<typeof Feather>['name'] =
    outcome?.kind === 'success' ? 'check-circle' : outcome?.kind === 'error' ? 'alert-triangle' : 'help-circle';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}>
        <View
          style={[styles.sheet, { backgroundColor: theme.colors.surfaceHighest, borderRadius: theme.radius.lg }]}
          accessibilityViewIsModal
          accessibilityLiveRegion="polite"
        >
          <View style={styles.head}>
            <Feather
              name={destructive ? 'alert-octagon' : 'alert-circle'}
              size={20}
              color={destructive ? theme.colors.statusError : theme.colors.statusWarning}
            />
            <Text style={[styles.title, { color: theme.colors.text }]} accessibilityRole="header">
              {impact.title}
            </Text>
          </View>

          <View style={[styles.fact, { borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
            <Text style={[styles.factLabel, { color: theme.colors.textMuted }]}>{target.label}</Text>
            <Text style={[styles.factValue, { color: theme.colors.text }]} numberOfLines={2}>
              {target.value}
            </Text>
          </View>

          {target.currentState || target.proposed ? (
            <View style={styles.delta}>
              <View style={styles.deltaCol}>
                <Text style={[styles.factLabel, { color: theme.colors.textMuted }]}>{t('status')}</Text>
                <Text style={[styles.deltaValue, { color: theme.colors.textSecondary }]} numberOfLines={2}>
                  {target.currentState ?? '—'}
                </Text>
              </View>
              <Feather name="arrow-right" size={14} color={theme.colors.textMuted} />
              <View style={styles.deltaCol}>
                <Text style={[styles.factLabel, { color: theme.colors.textMuted }]}>After</Text>
                <Text style={[styles.deltaValue, { color: theme.colors.text }]} numberOfLines={2}>
                  {target.proposed ?? '—'}
                </Text>
              </View>
            </View>
          ) : null}

          <Text style={[styles.message, { color: theme.colors.textSecondary }]}>{impact.message}</Text>

          {outcome ? (
            <View
              style={[styles.outcome, { backgroundColor: outcomeTone.bg, borderColor: outcomeTone.border, borderRadius: theme.radius.sm }]}
              accessibilityRole="alert"
            >
              <Feather name={outcomeIcon} size={14} color={outcomeTone.fg} />
              <View style={styles.outcomeText}>
                <Text style={[styles.outcomeMessage, { color: outcomeTone.fg }]}>{outcome.message}</Text>
                {outcome.reference ? (
                  <Text style={[styles.outcomeRef, { color: outcomeTone.fg }]} numberOfLines={1}>
                    {outcome.reference}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
              activeOpacity={0.7}
              onPress={onClose}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={outcome ? 'Close' : 'Cancel'}
              accessibilityState={{ disabled: busy }}
            >
              <Text style={[styles.btnText, { color: theme.colors.text }]}>{outcome ? 'Close' : 'Cancel'}</Text>
            </TouchableOpacity>

            {!outcome ? (
              <TouchableOpacity
                style={[
                  styles.btn,
                  {
                    backgroundColor: busy ? theme.colors.surfaceHigh : confirmTone.fg,
                    borderColor: 'transparent',
                    borderRadius: theme.radius.md,
                  },
                ]}
                activeOpacity={0.8}
                onPress={onConfirm}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                accessibilityLabel={impact.confirmLabel}
              >
                <Text style={[styles.btnText, { color: busy ? theme.colors.textSecondary : '#ffffff' }]}>
                  {busy ? t('updating') : impact.confirmLabel}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { padding: 16, gap: 10, maxWidth: 560, width: '100%', alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: '800', flexShrink: 1 },
  fact: { borderWidth: StyleSheet.hairlineWidth, padding: 8 },
  factLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  factValue: { fontSize: 14, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  deltaCol: { flex: 1, minWidth: 0 },
  deltaValue: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  message: { fontSize: 13, lineHeight: 19 },
  outcome: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderWidth: StyleSheet.hairlineWidth },
  outcomeText: { flex: 1, minWidth: 0 },
  outcomeMessage: { fontSize: 13, fontWeight: '700' },
  outcomeRef: { fontSize: 11, marginTop: 2, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  btn: { flex: 1, minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  btnText: { fontSize: 15, fontWeight: '800' },
});
