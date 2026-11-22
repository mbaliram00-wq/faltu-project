/**
 * PickingScreen — one order, line by line.
 *
 * The screen answers the 2-second test (§4): which order, how many lines, what
 * is short, and what the picker does next.
 *
 * Scan confirm and shelf location ARE available (Product.barcode /
 * Product.location, GET /stores/:id/scan). A line is only scannable when its
 * product carries a barcode; the rest are confirmed from the list and the UI
 * says which case it is rather than implying a capability it lacks.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order, OrderEvent } from '@faltu/api-client';
import { availableLookup, type PickerActions, type PickerState } from '../hooks/usePicker';
import {
  clampPickedQty,
  floorJob,
  floorTransition,
  keysFor,
  lineKey,
  lineStateOf,
  pickLineMutationKey,
  progressSummary,
  scanVerdict,
  scannedQty,
  stageLabel,
  stageOf,
  summarisePick,
} from '../lib/picking';
import { orderRef, plural, relativeAge, shortId } from '../lib/format';
import { isLatestRequest } from '../lib/latest-request';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { LineRow } from '../components/LineRow';
import { ScanSheet } from '../components/ScanSheet';
import { SubstitutionSheet, type SubstitutionContext } from '../components/SubstitutionSheet';
import { EmptyState, Notice, Pill, SectionHeader, SkeletonList, toneColors } from '../components/ui';

export function PickingScreen({
  order,
  state,
  actions,
  theme,
  onBack,
}: {
  order: Order;
  state: PickerState;
  actions: PickerActions;
  theme: FaltuTheme;
  onBack: () => void;
}) {
  const now = useNow(1000, true);
  const [eventState, setEventState] = useState<{
    orderId: string;
    events: OrderEvent[] | null;
    error: string | null;
  } | null>(null);
  const eventRequestId = useRef(0);
  const [subOpen, setSubOpen] = useState(false);
  const [scanFor, setScanFor] = useState<string | null>(null);
  // The tab bar hides while an order is open, so the pinned footer loses the
  // bottom inset that bar used to carry — reclaim it here.
  const insets = useSafeAreaInsets();

  const id = String(order.id);
  const status = String(order.status);
  const stage = stageOf(status);
  const availableOf = availableLookup(state.inventory);
  const progress = state.pickProgress[id];
  const summary = summarisePick(order, availableOf, progress);
  const progressReady = progress !== undefined;
  const lineKeys = keysFor(summary.lines);
  const progressStats = progressSummary(summary.lines, lineKeys, progress ?? {});
  const progressComplete = summary.lines.length === 0 || (progressReady && progressStats.remainingLines === 0);
  const missingProgressLines = lineKeys.filter((key) => progress?.[key] === undefined).length;
  const job = floorJob(state.me?.role);
  const transition = floorTransition(status, job);
  // Picker owns item decisions; packer may review the same list but only seal.
  const canPick = stage === 'PICKING' && job === 'picker';
  const canStartPick = stage === 'TO_START' && job === 'picker';
  const canSubstitute = canPick;
  // Everything the customer will not receive: catalogue shortfall plus units
  // the picker counted short off the shelf.
  const shortUnits = summary.shortfallUnits + summary.shortPickedUnits;

  /** A write is in flight for this line — do not stack another. */
  // A single server picklist PATCH updates the whole order snapshot. Lock all
  // line controls in this order until that response is reconciled.
  const busyFor = (_productId: string) => state.pendingOrders.has(id);

  /** Current line, its hydrated product, and the order list re-keyed by index. */
  const { current, sortedLines } = useMemo(() => {
    const rows = summary.lines.map((line, idx) => ({
      line,
      idx,
      key: lineKeys[idx] ?? lineKey(line.productId, idx),
      picked: progress?.[lineKeys[idx] ?? lineKey(line.productId, idx)]?.pickedQty ?? 0,
      product: state.productMap.get(line.productId),
    }));
    if (!canPick) return { current: null, sortedLines: rows };

    // Unfinished lines lead, in order. A short pick counts as handled — the
    // picker decided, so do not nag them about it again.
    const open = rows.filter((r) => lineStateOf(r.line.quantity, progress?.[r.key]) === 'PENDING');
    const rest = rows.filter((r) => lineStateOf(r.line.quantity, progress?.[r.key]) !== 'PENDING');
    const ordered = [...open, ...rest];
    return { current: open[0] ?? null, sortedLines: ordered };
  }, [canPick, summary.lines, lineKeys, progress, state.productMap]);

  /** A rejected write for a line this order owns, named for the operator. */
  const lineErrors = sortedLines
    .filter((r) => state.lineErrors[pickLineMutationKey(id, r.line.productId)])
    .map((r) => ({
      productId: r.line.productId,
      name: r.product?.name ?? shortId(r.line.productId),
      message: state.lineErrors[pickLineMutationKey(id, r.line.productId)] as string,
    }));

  /**
   * Write a quantity straight to the server. No confirmation sheet — a stepper
   * tap is the picker's most frequent action and a dialog on each one would
   * double the taps. Absolute value + server clamp means a double tap or a
   * retry cannot inflate the count. The line only advances once the write lands.
   */
  const commitQty = async (productId: string, qty: number, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') => {
    const lineIndex = summary.lines.findIndex((l) => l.productId === productId);
    const line = summary.lines[lineIndex];
    const lineKeyForWrite = lineKeys[lineIndex];
    if (!line || !progressReady || !lineKeyForWrite || !progress?.[lineKeyForWrite]) return false;
    return actions.mutate.setPickedQty(id, productId, clampPickedQty(line.quantity, qty), reason);
  };

  const loadEvents = () => {
    const requestId = ++eventRequestId.current;
    const orderId = id;
    setEventState({ orderId, events: null, error: null });
    void actions
      .loadOrderEvents(orderId)
      .then((events) => {
        if (isLatestRequest(requestId, eventRequestId.current)) {
          setEventState({ orderId, events, error: null });
        }
      })
      .catch((e) => {
        if (isLatestRequest(requestId, eventRequestId.current)) {
          setEventState({ orderId, events: null, error: e instanceof Error ? e.message : String(e) });
        }
      });
  };

  useEffect(() => {
    loadEvents();
    void actions.loadPicklist(id);
    return () => {
      // Invalidate order-scoped reads and candidate state on order change/unmount.
      eventRequestId.current += 1;
      actions.clearCandidates();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Reload the history after any settled mutation so the audit trail matches.
  const mutationAt = state.lastMutationAt;
  useEffect(() => {
    if (mutationAt) loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutationAt]);

  const visibleEventState = eventState?.orderId === id
    ? eventState
    : { orderId: id, events: null, error: null };
  const events = visibleEventState.events;
  const eventsError = visibleEventState.error;

  const pending = state.pendingOrders.has(id);
  const error = state.orderErrors[id] ?? null;
  const age = order.createdAt ? relativeAge(now - Date.parse(String(order.createdAt))) : null;

  const substitutionContext: SubstitutionContext | null = state.candidates
    ? {
        orderId: state.candidates.orderId,
        productId: state.candidates.productId,
        originalName: state.productMap.get(String(state.candidates.productId))?.name ?? shortId(state.candidates.productId),
        originalPricePaisa: state.productMap.get(String(state.candidates.productId))?.pricePaisa ?? 0,
        candidates: state.candidates.items,
        loading: state.candidates.loading,
        error: state.candidates.error,
      }
    : null;

  const primary = () => {
    const ref = orderRef(id);
    if (!transition) return;
    if (transition.action === 'start') {
      actions.request(
        'START_PICK',
        { label: 'Order', value: ref, currentState: stageLabel('TO_START'), proposed: stageLabel('PICKING') },
        () => actions.mutate.startPick(id),
      );
      return;
    }
    if (summary.canPack) {
      actions.request(
        'PACK_ORDER',
        { label: 'Order', value: ref, currentState: stageLabel('PICKING'), proposed: stageLabel('PACKED') },
        () => actions.mutate.markPacked(id),
      );
    } else {
      actions.request(
        'PACK_WITH_SHORTFALL',
        {
          label: 'Order',
          value: ref,
          currentState: `${summary.blocked.length + summary.shortPickedLines} lines short`,
          proposed: `Packed without ${shortUnits} units`,
        },
        () => actions.mutate.markPacked(id),
      );
    }
  };

  return (
    <>
      <ScrollView style={styles.wrap} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel={`Back to ${t('back')}`}>
          <Feather name="arrow-left" size={18} color={theme.colors.text} />
          <Text style={[styles.backText, { color: theme.colors.text }]}>{t('back')}</Text>
        </TouchableOpacity>

        {/* Header: what order, how far along, how urgent. */}
        <View style={[styles.header, { backgroundColor: theme.colors.surfaceHigh, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
          <Text style={[styles.ref, { color: theme.colors.text }]} accessibilityRole="header">
            {orderRef(id)}
          </Text>
          <View style={styles.headerRow}>
            <Pill
              label={stageLabel(stage)}
              tone={stage === 'PICKING' ? 'accent' : stage === 'TO_START' ? 'warning' : 'success'}
              theme={theme}
            />
            {age ? <Text style={[styles.age, { color: theme.colors.textMuted }]}>accepted {age} ago</Text> : null}
          </View>
          <Text style={[styles.counts, { color: theme.colors.text }]}>
            {plural(summary.totalLines, t('line'), t('lines'))} · {plural(summary.totalUnits, t('unit'), t('units'))}
          </Text>

          {/* How far along the pick is. Device-local, so it says so. */}
          {canPick && progressReady ? (
            <View
              style={styles.progressWrap}
              accessibilityRole="progressbar"
              accessibilityLabel={`${t('recorded')} ${progressStats.handledLines} of ${progressStats.totalLines}`}
            >
              <View style={styles.progressRow}>
                <Text style={[styles.progressLabel, { color: theme.colors.text }]}>
                  {t('recorded')} {progressStats.handledLines}/{progressStats.totalLines}
                </Text>
                <Text style={[styles.progressPct, { color: theme.colors.textMuted }]}>{progressStats.percent}%</Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceHighest, borderRadius: theme.radius.sm }]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${progressStats.percent}%`,
                      backgroundColor: progressStats.shortLines > 0 ? theme.colors.statusWarning : theme.colors.accent,
                      borderRadius: theme.radius.sm,
                    },
                  ]}
                />
              </View>
              {progressStats.shortLines > 0 ? (
                <Text style={[styles.progressNote, { color: theme.colors.statusWarning }]}>
                  {plural(progressStats.shortLines, t('line'), t('lines'))} {t('pickedShort').toLowerCase()} · {plural(summary.shortPickedUnits, t('unit'), t('units'))} {t('left').toLowerCase()}
                </Text>
              ) : (
                <Text style={[styles.progressNote, { color: theme.colors.textMuted }]}>
                  {t('pickFromServer')}
                </Text>
              )}
            </View>
          ) : null}

          {summary.substitutedLines > 0 ? (
            <Text style={[styles.subCount, { color: theme.colors.statusInfo }]}>
              {plural(summary.substitutedLines, t('line'), t('lines'))} already substituted
            </Text>
          ) : null}
        </View>

        {/* Blocked work: stated plainly, with the way out. */}
        {summary.blockReason != null ? (
          <View
            style={[styles.blocked, { backgroundColor: theme.colors.statusWarningSurface, borderColor: theme.colors.statusWarning, borderRadius: theme.radius.sm }]}
            accessibilityRole="alert"
          >
            <Feather name="alert-triangle" size={15} color={theme.colors.statusWarning} />
            <View style={styles.blockedText}>
              <Text style={[styles.blockedTitle, { color: theme.colors.statusWarning }]}>{t('blockedTitle')}</Text>
              <Text style={[styles.blockedBody, { color: theme.colors.textSecondary }]}>{summary.blockReason}</Text>
            </View>
          </View>
        ) : null}

        {canPick && current == null ? (
          <Notice icon="check-circle" title={t('allPicked')} body={t('allPickedSub')} theme={theme} />
        ) : null}

        {/*
          One list, not an active card plus a duplicate checklist. The current
          line is highlighted and sits first (see sortedLines) — the picker
          works top-down and can correct any line they mis-counted.
        */}
        {canPick && (!progressReady || !progressComplete) ? (
          <View style={[styles.errorBox, { backgroundColor: theme.colors.statusWarningSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
            <Feather name="alert-circle" size={15} color={theme.colors.statusWarning} />
            <Text style={[styles.errorText, { color: theme.colors.textSecondary }]}>
              {!progressReady
                ? state.orderErrors[id] ? `Pick progress unavailable: ${state.orderErrors[id]}` : t('loadingProgress')
                : missingProgressLines > 0
                  ? `${missingProgressLines} line(s) have no confirmed server pick record. Refresh before recording or packing.`
                  : t('progressIncomplete')}
            </Text>
            {progressReady || state.orderErrors[id] ? (
              <TouchableOpacity onPress={() => void actions.loadPicklist(id)} accessibilityRole="button" accessibilityLabel={t('retry')}>
                <Text style={[styles.retry, { color: theme.colors.statusWarning }]}>{t('retry')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        <SectionHeader title={t('items')} count={summary.totalLines} theme={theme} />
        {sortedLines.map(({ line, idx, product }) => (
          <LineRow
            key={lineKeys[idx] ?? lineKey(line.productId, idx)}
            line={line}
            progress={progress?.[lineKeys[idx] ?? lineKey(line.productId, idx)]}
            progressReady={progressReady}
            onRecord={(qty, reason) => void commitQty(line.productId, qty, reason)}
            name={product?.name ?? shortId(line.productId)}
            category={product?.category ?? null}
            brand={product?.brand ?? null}
            packSize={product?.packSize ?? null}
            location={product?.location ?? null}
            imageUrl={product?.imageUrl ?? null}
            theme={theme}
            canPick={canPick}
            canStartPick={canStartPick}
            canSubstitute={canSubstitute}
            busy={busyFor(line.productId)}
            active={current?.line.productId === line.productId}
            onScan={() => setScanFor(line.productId)}
            onSubstitute={() => {
              actions.loadCandidates(id, line.productId);
              setSubOpen(true);
            }}
          />
        ))}

        {/*
          Per-line write failures are the ones that matter mid-pick: the number on
          screen did not land on the server, so it must be shown against that line
          rather than only in a corner.
        */}
        {lineErrors.map(({ productId, name, message }) => (
          <View
            key={productId}
            style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
            <Text style={[styles.errorText, { color: theme.colors.statusError }]}>
              {name}: {message}
            </Text>
          </View>
        ))}

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
            <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
            <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{error}</Text>
          </View>
        ) : null}

        <SectionHeader title={t('history')} count={events?.length} theme={theme} />
        {eventsError ? (
          <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
            <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
            <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{eventsError}</Text>
            <TouchableOpacity
              onPress={loadEvents}
              accessibilityRole="button"
              accessibilityLabel={t('retry')}
              // Inline in a dense error row, so the hit area is grown with
              // hitSlop rather than a minHeight that would stretch the row.
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={[styles.retry, { color: theme.colors.statusError }]}>{t('retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : events == null ? (
          <SkeletonList theme={theme} count={2} />
        ) : events.length === 0 ? (
          <EmptyState icon="clock" title={t('noEvents')} body={t('noEventsSub')} theme={theme} />
        ) : (
          <View accessibilityRole="list" accessibilityLabel={`${t('history')}, ${events.length}`}>
            {[...events]
              .sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? 1 : -1))
              .map((e, idx) => {
                const tc = toneColors('accent', theme.colors);
                return (
                  <View key={String(e.id ?? idx)} style={styles.event}>
                    <View style={[styles.dot, { backgroundColor: tc.fg }]} />
                    <View style={styles.eventBody}>
                      <Text style={[styles.eventTime, { color: theme.colors.textMuted }]}>
                        {new Date(String(e.createdAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                      <Text style={[styles.eventText, { color: theme.colors.text }]}>
                        {humanizeEnum(String(e.fromStatus))} → {humanizeEnum(String(e.toStatus))}
                      </Text>
                      {e.note ? <Text style={[styles.eventNote, { color: theme.colors.textSecondary }]}>{String(e.note)}</Text> : null}
                    </View>
                  </View>
                );
              })}
          </View>
        )}
      </ScrollView>

      {/* The primary action is pinned in thumb reach (§41). */}
      {transition ? (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme.colors.surfaceHighest,
              borderTopColor: theme.colors.border,
              paddingBottom: 10 + insets.bottom,
            },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              {
                backgroundColor: pending || (transition.action === 'pack' && !progressReady) ? theme.colors.surfaceHigh : summary.canPack || transition.action === 'start' ? theme.colors.accent : theme.colors.statusError,
                borderRadius: theme.radius.md,
              },
            ]}
            activeOpacity={0.85}
            disabled={pending || (transition.action === 'pack' && !progressComplete)}
            onPress={primary}
            accessibilityRole="button"
            accessibilityState={{ disabled: pending || (transition.action === 'pack' && !progressComplete), busy: pending }}
            accessibilityLabel={
              transition.action === 'start'
                ? t('startPick')
                : !progressReady
                  ? t('loadingProgress')
                  : !progressComplete
                    ? t('progressIncomplete')
                    : summary.canPack
                  ? t('markPacked')
                  : t('packAnyway')
            }
          >
            <Text style={[styles.primaryText, { color: pending || (transition.action === 'pack' && !progressComplete) ? theme.colors.textSecondary : theme.colors.textOnAccent }]}>
              {pending
                ? transition.action === 'start'
                  ? t('starting')
                  : t('packing')
                : transition.action === 'pack' && !progressReady
                  ? t('loadingProgress')
                  : transition.action === 'pack' && !progressComplete
                    ? t('progressIncomplete')
                    : transition.action === 'start'
                  ? t('startPick')
                  : summary.canPack
                    ? t('markPacked')
                    : `${t('packAnyway')} (${plural(shortUnits, t('unit'), t('units'))} short)`}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <ScanSheet
        visible={scanFor != null}
        target={
          scanFor == null
            ? null
            : {
                productId: scanFor,
                name: state.productMap.get(scanFor)?.name ?? shortId(scanFor),
                barcode: state.productMap.get(scanFor)?.barcode ?? null,
                quantity: summary.lines.find((l) => l.productId === scanFor)?.quantity ?? 0,
                pickedQty: (() => {
                  const index = summary.lines.findIndex((line) => line.productId === scanFor);
                  const key = index >= 0 ? lineKeys[index] : undefined;
                  return key ? progress?.[key]?.pickedQty ?? 0 : 0;
                })(),
              }
        }
        storeId={state.storeId}
        theme={theme}
        onResolve={async (code) => {
          const p = await actions.scanBarcode(code);
          return p ? { id: String(p.id), name: p.name } : null;
        }}
        onConfirm={async (qty) => {
          // A scan increments one unit. Keep the sheet open until the operator
          // has scanned the full line; a short shelf count is recorded from the
          // line's explicit short-pick reason controls after closing the sheet.
          if (!scanFor) return false;
          const line = summary.lines.find((item) => item.productId === scanFor);
          if (!line) return false;
          const ok = await commitQty(scanFor, qty);
          if (ok && qty >= line.quantity) setScanFor(null);
          return ok;
        }}
        onClose={() => setScanFor(null)}
      />

      <SubstitutionSheet
        visible={subOpen && state.candidates != null}
        context={substitutionContext}
        busy={state.confirmBusy}
        theme={theme}
        onApply={(candidate) => {
          const ctx = state.candidates;
          if (!ctx) return;
          setSubOpen(false);
          actions.request(
            'APPLY_SUBSTITUTE',
            {
              label: 'Line',
              value: `${state.productMap.get(ctx.productId)?.name ?? shortId(ctx.productId)} → ${candidate.name}`,
              currentState: 'Original item',
              proposed: candidate.name,
            },
            () => actions.mutate.applySubstitute(ctx.orderId, ctx.productId, candidate.productId, candidate.name),
          );
        }}
        onClose={() => {
          setSubOpen(false);
          actions.clearCandidates();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 8 },
  backText: { fontSize: 15, fontWeight: '700' },
  header: { borderWidth: 1, padding: 12, gap: 6 },
  ref: { fontSize: 24, fontWeight: '800', letterSpacing: 1, fontVariant: ['tabular-nums'] },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  age: { fontSize: 12, fontVariant: ['tabular-nums'] },
  counts: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  progressWrap: { marginTop: 8, gap: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressLabel: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressPct: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, overflow: 'hidden' },
  progressFill: { height: 6 },
  progressNote: { fontSize: 11, fontWeight: '600' },
  subCount: { fontSize: 12, fontWeight: '600' },
  blocked: { flexDirection: 'row', gap: 8, borderWidth: 1, padding: 10, marginTop: 10 },
  blockedText: { flex: 1, minWidth: 0 },
  blockedTitle: { fontSize: 13, fontWeight: '800' },
  blockedBody: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginBottom: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
  retry: { fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
  event: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  eventBody: { flex: 1, minWidth: 0 },
  eventTime: { fontSize: 11, fontVariant: ['tabular-nums'] },
  eventText: { fontSize: 14, fontWeight: '700', marginTop: 1 },
  eventNote: { fontSize: 12, marginTop: 2 },
  footer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  primaryBtn: { minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primaryText: { fontSize: 17, fontWeight: '800', letterSpacing: 0.4, textAlign: 'center' },
});
