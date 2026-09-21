/**
 * OrderTimeline — the audit view of an order.
 *
 * §12: `OrderEvent` is the authoritative history; the mutable status is only
 * the current state, and the UI must show both. §13: each event carries
 * timestamp, actor, from → to, reason, and a classification so a normal
 * transition is visually distinct from a failure, a retry, or a human
 * intervention — without becoming a wall of log text.
 */
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { eventKindLabel, type ClassifiedEvent, type EventKind } from '../lib/timeline';
import { shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { Pill, toneColors, type Tone } from './ui';

const KIND_VISUAL: Record<EventKind, { tone: Tone; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  normal: { tone: 'neutral', icon: 'arrow-right' },
  intervention: { tone: 'info', icon: 'user-check' },
  failure: { tone: 'error', icon: 'alert-triangle' },
  retry: { tone: 'warning', icon: 'refresh-cw' },
  terminal: { tone: 'success', icon: 'check-circle' },
  reversal: { tone: 'warning', icon: 'rotate-ccw' },
};

function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function OrderTimeline({
  events,
  theme,
  buyerId,
}: {
  events: ClassifiedEvent[];
  theme: FaltuTheme;
  buyerId?: string | null;
}) {
  if (events.length === 0) {
    return (
      <View style={styles.empty}>
        <Feather name="clock" size={28} color={theme.colors.textMuted} />
        <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>{t('noEvents')}</Text>
        <Text style={[styles.emptyBody, { color: theme.colors.textMuted }]}>{t('noEventsSub')}</Text>
      </View>
    );
  }

  return (
    <View accessibilityRole="list" accessibilityLabel={`${t('eventHistory')}, ${events.length}`}>
      {events.map((e, idx) => {
        const v = KIND_VISUAL[e.kind];
        const tc = toneColors(v.tone, theme.colors);
        const last = idx === events.length - 1;
        return (
          <View key={String(e.event.id ?? idx)} style={styles.item} accessibilityRole="listitem">
            {/* Rail: dot + connector, so the sequence reads as a timeline. */}
            <View style={styles.rail}>
              <View style={[styles.dot, { backgroundColor: tc.fg }]} />
              {!last ? <View style={[styles.line, { backgroundColor: theme.colors.border }]} /> : null}
            </View>

            <View style={styles.body}>
              <View style={styles.topRow}>
                <Text style={[styles.time, { color: theme.colors.textSecondary }]}>{clock(e.createdAt)}</Text>
                <Pill label={eventKindLabel(e.kind)} tone={v.tone} icon={v.icon} theme={theme} small />
                <View style={styles.spacer} />
              </View>

              <Text style={[styles.transition, { color: theme.colors.text }]}>
                {humanizeEnum(e.from)} → {humanizeEnum(e.to)}
              </Text>

              <View style={styles.metaRow}>
                <Feather name="user" size={11} color={theme.colors.textMuted} />
                <Text style={[styles.meta, { color: theme.colors.textMuted }]} numberOfLines={1}>
                  {e.byStaff ? 'Staff' : e.event.actorId === buyerId ? 'Buyer' : 'System'} ·{' '}
                  {shortId(String(e.event.actorId ?? '—'), 8)}
                </Text>
              </View>

              {e.note ? (
                <View style={[styles.note, { borderLeftColor: theme.colors.statusInfo, backgroundColor: theme.colors.statusInfoSurface }]}>
                  <Text style={[styles.noteLabel, { color: theme.colors.textMuted }]}>{t('reason')}</Text>
                  <Text style={[styles.noteText, { color: theme.colors.text }]}>{e.note}</Text>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptyBody: { fontSize: 13, textAlign: 'center' },
  item: { flexDirection: 'row', gap: 10 },
  rail: { width: 14, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  line: { width: StyleSheet.hairlineWidth, flex: 1, minHeight: 18, marginVertical: 2 },
  body: { flex: 1, minWidth: 0, paddingBottom: 14, gap: 3 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  spacer: { flex: 1 },
  time: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  transition: { fontSize: 14, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: 11, flexShrink: 1, fontVariant: ['tabular-nums'] },
  note: { borderLeftWidth: 3, paddingHorizontal: 8, paddingVertical: 5, marginTop: 3 },
  noteLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  noteText: { fontSize: 13, marginTop: 1, lineHeight: 17 },
});
