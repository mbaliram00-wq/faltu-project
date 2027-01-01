import React from 'react';
import { ActivityIndicator, View, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import type { TrackingTimeline } from '../utils/trackingTimeline';
import { useLocale } from '../i18n/LocaleProvider';
export type { TrackingStepId, TrackingStep, TrackingTimeline } from '../utils/trackingTimeline';
export { trackingTimeline } from '../utils/trackingTimeline';

interface TrackingTimelineViewProps {
  timeline: TrackingTimeline;
  /** Optional stepId → ISO timestamp (from order events); renders right-aligned per step. */
  times?: Record<string, string>;
}

export function TrackingTimelineView({ timeline, times }: TrackingTimelineViewProps) {
  const { colors, space } = useTheme();
  const { t, locale } = useLocale();
  const lastIndex = timeline.steps.length - 1;
  return (
    <View>
      {timeline.steps.map((step, i) => {
        const stateLabel = t(step.current ? 'tracking.progressInProgress' : step.done ? 'tracking.progressDone' : 'tracking.progressPending');
        return (
          <View
            key={step.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, paddingVertical: 6 }}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`${step.label}, ${stateLabel}`}
          >
            {/* Full-height rail segment — rows are adjacent, so the line runs continuous across steps */}
            {i < lastIndex ? (
              <View
                style={{
                  position: 'absolute',
                  left: 9,
                  top: 0,
                  bottom: 0,
                  width: 2,
                  backgroundColor: step.done ? colors.statusSuccess : colors.border,
                }}
              />
            ) : null}
            <View style={{ width: 20, alignItems: 'center', zIndex: 1, backgroundColor: 'transparent' }}>
              <View style={{
                width: 10, height: 10, borderRadius: 5,
                backgroundColor: step.current ? colors.accent : step.done ? colors.statusSuccess : colors.border,
              }} />
            </View>
            <Text
              style={[
                type.label,
                {
                  fontWeight: step.current ? '700' : '400',
                  color: step.current ? colors.text : step.done ? colors.statusSuccess : colors.textMuted,
                },
              ]}
            >
              {step.label}
            </Text>
            {step.current ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : step.done ? (
              <Feather name="check" size={12} color={colors.statusSuccess}  importantForAccessibility="no" />
            ) : null}
            {times?.[step.id] ? (
              <Text
                style={[
                  type.caption,
                  { color: colors.textMuted, marginLeft: 'auto' },
                ]}
                accessibilityLabel={t('tracking.doneAt').replace('{time}', new Date(times[step.id]).toLocaleString(locale === 'en' ? 'en-IN' : 'hi-IN'))}
              >
                {new Date(times[step.id]).toLocaleString(locale === 'en' ? 'en-IN' : 'hi-IN', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </Text>
            ) : null}
          </View>
        );
      })}
      {timeline.statusText ? (
        <Text style={[type.caption, { color: colors.textMuted, marginTop: space.xs }]}>
          {timeline.statusText}
        </Text>
      ) : null}
    </View>
  );
}
