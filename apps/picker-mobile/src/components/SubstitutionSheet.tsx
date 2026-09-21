/**
 * SubstitutionSheet — decision support for one unfulfillable line.
 *
 * §22: the picker decides from ORIGINAL → REPLACEMENT → PRICE CHANGE. The
 * server only permits substitution while the order is PICKING, and it — not
 * this sheet — computes the final total, so the sheet shows the price delta the
 * engine reported and never re-derives the order total itself.
 *
 * §23 (customer substitution policy) is NOT shown because the backend records
 * no such preference; claiming one would be a lie the picker might act on.
 */
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { paisa, signedPaisa, shortId } from '../lib/format';
import { substitutionImpact, type SubstituteCandidate } from '../lib/substitution';
import { t } from '../lib/strings';
import { Pill, Spinner, toneColors } from './ui';

export interface SubstitutionContext {
  orderId: string;
  productId: string;
  originalName: string;
  originalPricePaisa: number;
  candidates: SubstituteCandidate[];
  loading: boolean;
  error: string | null;
}

export function SubstitutionSheet({
  visible,
  context,
  busy,
  theme,
  onApply,
  onClose,
}: {
  visible: boolean;
  context: SubstitutionContext | null;
  busy: boolean;
  theme: FaltuTheme;
  onApply: (candidate: SubstituteCandidate) => void;
  onClose: () => void;
}) {
  if (!context) return null;

  const inStock = context.candidates.filter((c) => c.inStock);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}>
        <View
          style={[styles.sheet, { backgroundColor: theme.colors.surfaceHighest, borderRadius: theme.radius.lg }]}
          accessibilityViewIsModal
        >
          <View style={styles.head}>
            <Text style={[styles.title, { color: theme.colors.text }]} accessibilityRole="header">
              {t('candidates')}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              disabled={busy}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('close')}
            >
              <Feather name="x" size={20} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* ORIGINAL — always visible so the picker never loses the reference. */}
          <View style={[styles.original, { borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
            <Text style={[styles.label, { color: theme.colors.textMuted }]}>Original</Text>
            <Text style={[styles.originalName, { color: theme.colors.text }]} numberOfLines={2}>
              {context.originalName}
            </Text>
            <Text style={[styles.originalPrice, { color: theme.colors.textSecondary }]}>
              {paisa(context.originalPricePaisa)}
            </Text>
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {context.loading ? (
              <Spinner theme={theme} label="Loading replacements" />
            ) : context.error ? (
              <View
                style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]}
                accessibilityRole="alert"
              >
                <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
                <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{context.error}</Text>
              </View>
            ) : context.candidates.length === 0 ? (
              <View style={styles.empty}>
                <Feather name="slash" size={28} color={theme.colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>{t('noCandidates')}</Text>
                <Text style={[styles.emptyBody, { color: theme.colors.textMuted }]}>{t('noCandidatesSub')}</Text>
              </View>
            ) : (
              context.candidates.map((c) => {
                const tc = toneColors(c.inStock ? 'success' : 'neutral', theme.colors);
                return (
                  <View
                    key={c.productId}
                    style={[
                      styles.candidate,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: c.inStock ? theme.colors.border : theme.colors.borderStrong,
                        borderRadius: theme.radius.md,
                      },
                    ]}
                  >
                    <View style={styles.candidateMain}>
                      <Text style={[styles.candidateName, { color: theme.colors.text }]} numberOfLines={2}>
                        {c.name}
                      </Text>
                      <View style={styles.candidateMeta}>
                        <Text style={[styles.candidatePrice, { color: theme.colors.textSecondary }]}>
                          {paisa(c.pricePaisa)}
                        </Text>
                        <Text style={[styles.impact, { color: c.priceDeltaPaisa === 0 ? theme.colors.textMuted : c.priceDeltaPaisa > 0 ? theme.colors.statusWarning : theme.colors.statusSuccess }]}>
                          {substitutionImpact(c)}
                        </Text>
                      </View>
                      <View style={styles.candidateBadges}>
                        <Pill
                          label={`${t('stockOnHand')} ${c.available}`}
                          tone={c.inStock ? 'success' : 'error'}
                          theme={theme}
                          small
                        />
                        {c.sameCategory ? <Pill label={c.category ?? ''} tone="neutral" theme={theme} small /> : null}
                      </View>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.applyBtn,
                        {
                          backgroundColor: c.inStock && !busy ? theme.colors.accent : theme.colors.surfaceHigh,
                          borderRadius: theme.radius.sm,
                        },
                      ]}
                      activeOpacity={0.8}
                      disabled={!c.inStock || busy}
                      onPress={() => onApply(c)}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !c.inStock || busy }}
                      accessibilityLabel={`${t('apply')} ${c.name}, ${substitutionImpact(c)}`}
                    >
                      <Text
                        style={[
                          styles.applyText,
                          { color: c.inStock && !busy ? theme.colors.textOnAccent : theme.colors.textMuted },
                        ]}
                      >
                        {t('apply')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* What the picker can do when nothing works. */}
          {!context.loading && !context.error && inStock.length === 0 ? (
            <View style={[styles.noSub, { borderColor: theme.colors.statusWarning, borderRadius: theme.radius.sm }]}>
              <Feather name="alert-triangle" size={14} color={theme.colors.statusWarning} />
              <Text style={[styles.noSubText, { color: theme.colors.statusWarning }]}>
                {t('noSubstitute')} — {t('noSubstituteSub')}
              </Text>
            </View>
          ) : null}

          <Text style={[styles.footNote, { color: theme.colors.textMuted }]}>
            Order {shortId(context.orderId, 8)} · the order total is recalculated by the server
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { padding: 16, gap: 10, maxWidth: 640, width: '100%', alignSelf: 'center', maxHeight: '88%' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '800' },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  original: { borderWidth: 1, padding: 10 },
  label: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  originalName: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  originalPrice: { fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  list: { maxHeight: 380 },
  listContent: { gap: 8, paddingVertical: 2 },
  candidate: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, padding: 10 },
  candidateMain: { flex: 1, minWidth: 0 },
  candidateName: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  candidateMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3 },
  candidatePrice: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  impact: { fontSize: 12, fontWeight: '700' },
  candidateBadges: { flexDirection: 'row', gap: 6, marginTop: 5, flexWrap: 'wrap' },
  applyBtn: { minHeight: 48, minWidth: 84, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  applyText: { fontSize: 15, fontWeight: '800' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 24, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptyBody: { fontSize: 12, textAlign: 'center' },
  noSub: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 10 },
  noSubText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  footNote: { fontSize: 10, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
