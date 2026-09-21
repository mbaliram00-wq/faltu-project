/**
 * HealthPanel + IncidentCard — the command-center core.
 *
 * §5/§46: health is icon + label + value + supporting context, never colour
 * alone. §4: normal is calm, critical is obvious. §7: incidents lead with
 * severity → system → impact → next action, and glow is reserved for genuine
 * criticals so it keeps meaning something.
 */
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { HealthSnapshot, HealthState, Incident, IncidentSeverity } from '../lib/health';
import { relativeAge } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { Pill, toneColors, type Tone } from './ui';

const STATE_VISUAL: Record<HealthState, { tone: Tone; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  HEALTHY: { tone: 'success', icon: 'check-circle' },
  DEGRADED: { tone: 'warning', icon: 'alert-circle' },
  CRITICAL: { tone: 'error', icon: 'alert-octagon' },
  UNAVAILABLE: { tone: 'error', icon: 'wifi-off' },
  UNKNOWN: { tone: 'neutral', icon: 'help-circle' },
  STALE: { tone: 'warning', icon: 'clock' },
};

const SEVERITY_TONE: Record<IncidentSeverity, Tone> = {
  CRITICAL: 'error',
  HIGH: 'warning',
  MEDIUM: 'info',
};

export function healthLabel(state: HealthState): string {
  switch (state) {
    case 'HEALTHY':
      return t('healthy');
    case 'DEGRADED':
      return t('degraded');
    case 'CRITICAL':
      return t('critical');
    case 'UNAVAILABLE':
      return t('unavailable');
    case 'STALE':
      return t('stale');
    default:
      return t('unknown');
  }
}

/** Headline + probe rows. No KPI wall — only what is being monitored. */
export function HealthPanel({ snapshot, theme }: { snapshot: HealthSnapshot; theme: FaltuTheme }) {
  const { tone, icon } = STATE_VISUAL[snapshot.state];
  const tc = toneColors(tone, theme.colors);

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: theme.colors.surface, borderColor: tc.border, borderRadius: theme.radius.md },
      ]}
      accessibilityLabel={`${t('systemHealth')}: ${healthLabel(snapshot.state)}`}
    >
      <View style={styles.headline}>
        <Feather name={icon} size={22} color={tc.fg} />
        <Text style={[styles.headlineText, { color: tc.fg }]} accessibilityRole="header">
          {healthLabel(snapshot.state)}
        </Text>
        <View style={styles.spacer} />
        <Text style={[styles.headlineMeta, { color: theme.colors.textMuted }]}>{t('scopeGlobal')}</Text>
      </View>

      <View style={styles.probes}>
        {snapshot.probes.map((p) => {
          const pv = STATE_VISUAL[p.state];
          const pc = toneColors(pv.tone, theme.colors);
          return (
            <View key={p.key} style={styles.probe}>
              <Feather name={pv.icon} size={13} color={pc.fg} />
              <Text style={[styles.probeLabel, { color: theme.colors.text }]}>{p.label}</Text>
              <Text style={[styles.probeDetail, { color: theme.colors.textMuted }]} numberOfLines={1}>
                {p.detail}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/**
 * One incident. Severity is stated in words, the affected system is named, and
 * the next safe action is spelled out — the card should never leave an admin
 * guessing what to do.
 */
export function IncidentCard({
  incident,
  theme,
  onPress,
  onOpenMember,
}: {
  incident: Incident;
  theme: FaltuTheme;
  onPress?: (incident: Incident) => void;
  /** Jump straight to one affected order from the member list. */
  onOpenMember?: (ref: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const tone = SEVERITY_TONE[incident.severity];
  const tc = toneColors(tone, theme.colors);
  const critical = incident.severity === 'CRITICAL';
  const now = useNow(1000, true);

  const since = incident.since ? relativeAge(now - Date.parse(incident.since)) : null;
  const grouped = incident.members.length > 1;

  const shell = [
    styles.incident,
    {
      backgroundColor: theme.colors.surface,
      borderColor: tc.border,
      borderRadius: theme.radius.md,
      borderLeftWidth: critical ? 4 : 3,
      borderLeftColor: tc.fg,
    },
  ];

  const summary = (
    <View>
      <View style={styles.incidentTop}>
        <Pill label={incident.severity} tone={tone} icon="alert-triangle" theme={theme} />
        <Text style={[styles.incidentSystem, { color: theme.colors.textMuted }]}>{incident.system}</Text>
        <View style={styles.spacer} />
        {since ? <Text style={[styles.incidentAge, { color: theme.colors.textMuted }]}>{since}</Text> : null}
      </View>

      <Text style={[styles.incidentTitle, { color: theme.colors.text }]}>{incident.title}</Text>
      <Text style={[styles.incidentImpact, { color: theme.colors.textSecondary }]}>{incident.impact}</Text>

      <View style={styles.nextRow}>
        <Text style={[styles.nextLabel, { color: theme.colors.textMuted }]}>{t('nextAction')}</Text>
        <Text style={[styles.nextText, { color: theme.colors.text }]}>{incident.nextAction}</Text>
      </View>
    </View>
  );

  return (
    <View style={shell}>
      {/* The summary is the press target, never the whole card — the member
          toggle and member rows below must not fire it. */}
      {onPress ? (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => onPress(incident)}
          accessibilityRole="button"
          accessibilityLabel={`${incident.severity} ${t('incident')}: ${incident.title}. ${incident.impact} ${t('nextAction')}: ${incident.nextAction}`}
        >
          {summary}
        </TouchableOpacity>
      ) : (
        summary
      )}

      {/* One systemic condition, N affected orders. The list stays folded so
          ten stuck orders read as one line, not ten cards. */}
      {grouped ? (
        <View style={styles.membersWrap}>
          <TouchableOpacity
            style={styles.memberToggle}
            onPress={() => setExpanded((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={
              expanded
                ? `Hide the ${incident.members.length} affected orders`
                : `Show the ${incident.members.length} affected orders`
            }
          >
            <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={theme.colors.textSecondary} />
            <Text style={[styles.memberToggleText, { color: theme.colors.textSecondary }]}>
              {expanded
                ? `Hide ${incident.members.length} orders`
                : `Show ${incident.members.length} orders`}
            </Text>
          </TouchableOpacity>

          {expanded ? (
            <View accessibilityRole="list">
              {incident.members.map((m) => (
                <TouchableOpacity
                  key={m.ref}
                  style={[styles.memberRow, { borderTopColor: theme.colors.border }]}
                  onPress={() => onOpenMember?.(m.ref)}
                  disabled={!onOpenMember}
                  accessibilityRole="button"
                  accessibilityLabel={`Open order ${m.ref.slice(0, 8)}, ${m.detail} in this state`}
                >
                  <Text style={[styles.memberRef, { color: theme.colors.text }]}>#{m.ref.slice(0, 8).toUpperCase()}</Text>
                  <Text style={[styles.memberDetail, { color: theme.colors.textMuted }]}>{m.detail}</Text>
                  {onOpenMember ? <Feather name="chevron-right" size={14} color={theme.colors.textMuted} /> : null}
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Current-state + event-history pairing for order inspection (§12). */
export function CurrentStateHeader({
  status,
  theme,
  meta,
}: {
  status: string;
  theme: FaltuTheme;
  meta?: string;
}) {
  return (
    <View
      style={[styles.current, { backgroundColor: theme.colors.surfaceHigh, borderRadius: theme.radius.md, borderColor: theme.colors.border }]}
      accessibilityLabel={`${t('currentState')}: ${humanizeEnum(status)}`}
    >
      <Text style={[styles.currentLabel, { color: theme.colors.textMuted }]}>{t('currentState')}</Text>
      <Text style={[styles.currentValue, { color: theme.colors.text }]}>{humanizeEnum(status)}</Text>
      {meta ? <Text style={[styles.currentMeta, { color: theme.colors.textMuted }]}>{meta}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, padding: 12, gap: 10 },
  headline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headlineText: { fontSize: 20, fontWeight: '800', letterSpacing: 0.3 },
  headlineMeta: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  spacer: { flex: 1 },
  probes: { gap: 6 },
  probe: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  probeLabel: { fontSize: 13, fontWeight: '700', minWidth: 62 },
  probeDetail: { fontSize: 12, flexShrink: 1 },
  incident: { borderWidth: 1, padding: 12, marginBottom: 8, gap: 4 },
  incidentTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  incidentSystem: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  incidentAge: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  incidentTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  incidentImpact: { fontSize: 13, lineHeight: 18 },
  nextRow: { marginTop: 6, gap: 2 },
  nextLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  nextText: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  membersWrap: { marginTop: 8 },
  memberToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  memberToggleText: { fontSize: 13, fontWeight: '700' },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  memberRef: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  memberDetail: { fontSize: 12, flex: 1, fontVariant: ['tabular-nums'] },
  current: { borderWidth: StyleSheet.hairlineWidth, padding: 10, gap: 2 },
  currentLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  currentValue: { fontSize: 18, fontWeight: '800' },
  currentMeta: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
