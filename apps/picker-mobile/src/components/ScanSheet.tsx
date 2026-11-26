/**
 * ScanSheet — confirm one line by barcode.
 *
 * Rule that matters: a scan never marks an item picked on its own. The scanned
 * code must resolve to the product the picker was told to pick; anything else is
 * reported as a mismatch and writes nothing. Typed GTIN is the fallback for a
 * torn label or a denied camera, and it runs the same check.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { scanVerdict, scannedQty } from '../lib/picking';
import { t } from '../lib/strings';
import { Spinner, toneColors } from './ui';

export interface ScanTarget {
  productId: string;
  name: string;
  /** Null = this SKU has no GTIN, so it cannot be scan-confirmed. */
  barcode: string | null;
  quantity: number;
  /** Units already confirmed by the server before this scan session. */
  pickedQty: number;
}

type Feedback =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'saving' }
  | { kind: 'match'; name: string; pickedQty: number; remaining: number }
  | { kind: 'wrong'; scannedName: string | null }
  | { kind: 'unknown' }
  | { kind: 'none' }
  | { kind: 'error'; message: string };

export function ScanSheet({
  visible,
  target,
  storeId,
  theme,
  onResolve,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  target: ScanTarget | null;
  storeId: string;
  theme: FaltuTheme;
  /** Barcode → catalogue product in this store (null when unknown). */
  onResolve: (barcode: string) => Promise<{ id: string; name: string } | null>;
  /** Resolves true only after the server confirms the absolute pick quantity. */
  onConfirm: (qty: number) => Promise<boolean>;
  onClose: () => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'idle' });
  const [typed, setTyped] = useState('');
  const [useCamera, setUseCamera] = useState(false);
  const processingRef = useRef(false);
  const scopeRef = useRef({ active: false, generation: 0 });
  const targetProductId = target?.productId;

  useLayoutEffect(() => {
    const scope = scopeRef.current;
    scope.active = visible && targetProductId !== undefined;
    return () => {
      scope.active = false;
      scope.generation += 1;
      processingRef.current = false;
    };
  }, [visible, storeId, targetProductId]);

  const close = useCallback(() => {
    if (processingRef.current) return;
    scopeRef.current.active = false;
    scopeRef.current.generation += 1;
    setFeedback({ kind: 'idle' });
    setTyped('');
    setUseCamera(false);
    onClose();
  }, [onClose]);

  /** Resolve the code, then let the caller decide what the verdict means. */
  const check = useCallback(
    async (code: string) => {
      const scope = scopeRef.current;
      if (!visible || !target || !scope.active || processingRef.current) return;
      const owner = scope.generation;
      const current = () => scope.active && scope.generation === owner;
      processingRef.current = true;
      try {
        setFeedback({ kind: 'busy' });
        let resolved: { id: string; name: string } | null = null;
        try {
          resolved = await onResolve(code);
        } catch (e) {
          if (current()) setFeedback({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
          return;
        }
        if (!current()) return;
        const verdict = scanVerdict(code, target, resolved?.id ?? null);
        if (verdict === 'MATCH') {
          // One scan verifies one unit. The operator must scan each physical
          // unit; a SKU match is not evidence that the whole line was picked.
          const nextPickedQty = scannedQty(target.quantity, target.pickedQty);
          if (nextPickedQty <= target.pickedQty) {
            setFeedback({ kind: 'error', message: 'All ordered units are already recorded. Close this sheet to continue.' });
            return;
          }
          setFeedback({ kind: 'saving' });
          const saved = await onConfirm(nextPickedQty);
          if (!current()) return;
          if (saved) {
            setFeedback({
              kind: 'match',
              name: resolved?.name ?? target.name,
              pickedQty: nextPickedQty,
              remaining: Math.max(0, target.quantity - nextPickedQty),
            });
          } else {
            setFeedback({ kind: 'error', message: t('pickSaveFailed') });
          }
        } else if (verdict === 'WRONG_PRODUCT') {
          setFeedback({ kind: 'wrong', scannedName: resolved?.name ?? null });
        } else if (verdict === 'NO_BARCODE') {
          setFeedback({ kind: 'none' });
        } else {
          setFeedback({ kind: 'unknown' });
        }
      } catch (e) {
        if (current()) setFeedback({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      } finally {
        if (current()) processingRef.current = false;
      }
    },
    [visible, target, onResolve, onConfirm],
  );

  if (!target) return null;

  // null while the OS prompt is still unresolved — not yet a denial.
  const denied = permission != null && !permission.granted;
  const busy = feedback.kind === 'busy' || feedback.kind === 'saving';
  const tc = toneColors('error', theme.colors);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!busy) close(); }}>
      <View style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}>
        <View
          style={[styles.sheet, { backgroundColor: theme.colors.surfaceHighest, borderRadius: theme.radius.lg }]}
          accessibilityViewIsModal
        >
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={[styles.title, { color: theme.colors.text }]} accessibilityRole="header">
                {t('scanTitle')}
              </Text>
              <Text style={[styles.subtitle, { color: theme.colors.textMuted }]} numberOfLines={2}>
                {target.name} · {Math.max(0, target.quantity - target.pickedQty)} remaining to scan
              </Text>
            </View>
            <TouchableOpacity
              onPress={close}
              disabled={feedback.kind === 'busy' || feedback.kind === 'saving'}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('close')}
              accessibilityState={{ disabled: busy, busy }}
            >
              <Feather
                name="x"
                size={20}
                color={feedback.kind === 'busy' || feedback.kind === 'saving' ? theme.colors.textMuted : theme.colors.textSecondary}
              />
            </TouchableOpacity>
          </View>

          {/* Expected product stays visible so the picker knows what a hit means. */}
          {target.barcode ? (
            <View style={[styles.expect, { borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
              <Text style={[styles.expectLabel, { color: theme.colors.textMuted }]}>{t('expecting')}</Text>
              <Text style={[styles.expectCode, { color: theme.colors.text }]}>{target.barcode}</Text>
            </View>
          ) : null}

          <View style={styles.body}>
            {!target.barcode ? (
              <View style={styles.msgRow} accessibilityRole="alert">
                <Feather name="slash" size={16} color={theme.colors.textMuted} />
                <Text style={[styles.msg, { color: theme.colors.textSecondary }]}>{t('noBarcodeLine')}</Text>
              </View>
            ) : useCamera && permission?.granted ? (
              <>
                <View style={styles.frame}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={{
                      barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
                    }}
                    onBarcodeScanned={feedback.kind === 'idle' ? ({ data }) => void check(data) : undefined}
                  />
                  <View style={[styles.reticle, { borderColor: theme.colors.accent }]} />
                </View>
                <Text style={[styles.hint, { color: theme.colors.textMuted }]}>{t('pointAtBarcode')}</Text>
                {['wrong', 'unknown', 'error'].includes(feedback.kind) ? (
                  <TouchableOpacity onPress={() => setFeedback({ kind: 'idle' })} accessibilityRole="button" accessibilityLabel={t('scanAgain')}>
                    <Text style={[styles.link, { color: theme.colors.accent }]}>{t('scanAgain')}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={() => setUseCamera(false)} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} accessibilityLabel={t('typeInstead')}>
                  <Text style={[styles.link, { color: theme.colors.accent }]}>{t('typeInstead')}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {/* A denied camera must not block the typed fallback — the
                    picker still has to finish the line. */}
                {denied ? (
                  <View style={[styles.deniedBar, { backgroundColor: tc.bg, borderRadius: theme.radius.sm }]}>
                    <Feather name="camera-off" size={14} color={tc.fg} />
                    <Text style={[styles.deniedText, { color: theme.colors.textSecondary }]}>{t('cameraDenied')}</Text>
                    <TouchableOpacity
                      onPress={() => void requestPermission()}
                      style={[styles.miniBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.sm }]}
                      accessibilityRole="button"
                      accessibilityLabel={t('allowCamera')}
                    >
                      <Text style={[styles.miniBtnText, { color: theme.colors.text }]}>{t('allowCamera')}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                <TextInput
                  style={[styles.input, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.sm, color: theme.colors.text }]}
                  value={typed}
                  onChangeText={(v: string) => {
                    setTyped(v);
                    setFeedback({ kind: 'idle' });
                  }}
                  placeholder="8901030500015"
                  placeholderTextColor={theme.colors.textMuted}
                  keyboardType="number-pad"
                  editable={!busy}
                  accessibilityLabel={t('typeInstead')}
                />
                <TouchableOpacity
                  style={[
                    styles.checkBtn,
                    {
                      backgroundColor: typed.trim() && feedback.kind !== 'busy' && feedback.kind !== 'saving' ? theme.colors.accent : theme.colors.surfaceHigh,
                      borderRadius: theme.radius.sm,
                    },
                  ]}
                  disabled={!typed.trim() || feedback.kind === 'busy' || feedback.kind === 'saving'}
                  onPress={() => void check(typed)}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !typed.trim() || feedback.kind === 'busy' || feedback.kind === 'saving' }}
                  accessibilityLabel={t('checkBarcode')}
                >
                  <Text
                    style={[
                      styles.checkText,
                      { color: typed.trim() && feedback.kind !== 'busy' && feedback.kind !== 'saving' ? theme.colors.textOnAccent : theme.colors.textMuted },
                    ]}
                  >
                    {t('checkBarcode')}
                  </Text>
                </TouchableOpacity>
                {!denied ? (
                  <TouchableOpacity onPress={() => setUseCamera(true)} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} accessibilityLabel={t('useCamera')}>
                    <Text style={[styles.link, { color: theme.colors.accent }]}>{t('useCamera')}</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}

            {/* Scan outcome: word + icon, never colour alone. */}
            {feedback.kind === 'busy' ? <Spinner theme={theme} label={t('checkingBarcode')} /> : null}
            {feedback.kind === 'saving' ? <Spinner theme={theme} label={t('savingPick')} /> : null}
            {feedback.kind === 'match' ? (
              <View
                style={[styles.msgRow, { backgroundColor: theme.colors.statusSuccessSurface, borderRadius: theme.radius.sm }]}
                // RN has no "status" role; the polite live region is what makes
                // TalkBack announce the confirmed pick.
                accessibilityLiveRegion="polite"
              >
                <Feather name="check-circle" size={16} color={theme.colors.statusSuccess} />
                <Text style={[styles.msg, { color: theme.colors.statusSuccess }]}>
                  {feedback.name}: {feedback.pickedQty}/{target.quantity} units recorded
                  {feedback.remaining > 0 ? '. Scan one unit at a time; scan the next unit or close and record a short pick.' : ''}
                </Text>
                {feedback.remaining > 0 ? (
                  <TouchableOpacity
                    onPress={() => {
                      setFeedback({ kind: 'idle' });
                      setTyped('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('scanAgain')}
                  >
                    <Text style={[styles.link, { color: theme.colors.accent }]}>{t('scanAgain')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            {feedback.kind === 'wrong' ? (
              <View
                style={[styles.msgRow, { backgroundColor: tc.bg, borderRadius: theme.radius.sm }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
              >
                <Feather name="x-circle" size={16} color={tc.fg} />
                <Text style={[styles.msg, { color: tc.fg }]}>
                  {feedback.scannedName ? `${t('scanWrong')} ${feedback.scannedName}` : t('scanWrong')}
                </Text>
              </View>
            ) : null}
            {feedback.kind === 'unknown' ? (
              <View
                style={[styles.msgRow, { backgroundColor: tc.bg, borderRadius: theme.radius.sm }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
              >
                <Feather name="help-circle" size={16} color={tc.fg} />
                <Text style={[styles.msg, { color: tc.fg }]}>{t('scanUnknown')}</Text>
              </View>
            ) : null}
            {feedback.kind === 'none' ? (
              <View style={styles.msgRow} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <Feather name="slash" size={16} color={theme.colors.textMuted} />
                <Text style={[styles.msg, { color: theme.colors.textSecondary }]}>{t('noBarcodeLine')}</Text>
              </View>
            ) : null}
            {feedback.kind === 'error' ? (
              <View
                style={[styles.msgRow, { backgroundColor: tc.bg, borderRadius: theme.radius.sm }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
              >
                <Feather name="alert-triangle" size={16} color={tc.fg} />
                <Text style={[styles.msg, { color: tc.fg }]}>{feedback.message}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { padding: 16, gap: 10, maxWidth: 640, width: '100%', alignSelf: 'center', maxHeight: '92%' },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  headText: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  closeBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  expect: { borderWidth: 1, padding: 10, gap: 2 },
  expectLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  expectCode: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  body: { gap: 10, paddingVertical: 2 },
  frame: { height: 240, borderRadius: 8, overflow: 'hidden', backgroundColor: '#000' },
  reticle: { position: 'absolute', left: '18%', right: '18%', top: '34%', height: '32%', borderWidth: 2, borderRadius: 8 },
  input: { borderWidth: 1, paddingHorizontal: 12, minHeight: 48, fontSize: 16, fontVariant: ['tabular-nums'] },
  checkBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  checkText: { fontSize: 15, fontWeight: '800' },
  miniBtn: { borderWidth: 1, paddingHorizontal: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  miniBtnText: { fontSize: 13, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '700', textAlign: 'center', minHeight: 48, justifyContent: 'center' },
  hint: { fontSize: 12, textAlign: 'center' },
  deniedBar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, flexWrap: 'wrap' },
  deniedText: { flex: 1, minWidth: 120, fontSize: 12, lineHeight: 17 },
  msgRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, flexWrap: 'wrap' },
  msg: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600', lineHeight: 18 },
});