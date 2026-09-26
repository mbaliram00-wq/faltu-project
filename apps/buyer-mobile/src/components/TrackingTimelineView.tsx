import React from 'react';
import { ActivityIndicator, View, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import type { TrackingTimeline } from '../utils/trackingTimeline';
export type { TrackingStepId, TrackingStep, TrackingTimeline } from '../utils/trackingTimeline';
export { trackingTimeline } from '../utils/trackingTimeline';

interface TrackingTimelineViewProps {
  timeline: TrackingTimeline;
}

export function TrackingTimelineView({ timeline }: TrackingTimelineViewProps) {
  const { colors, space } = useTheme();
  const lastIndex = timeline.steps.length - 1;
  return (
    <View>
      {timeline.steps.map((step, i) => {
        const stateLabel = step.current ? 'in progress' : step.done ? 'done' : 'pending';
        return (
          <View
            key={step.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, paddingVertical: 6 }}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`${step.label}, ${stateLabel}`}
          >
            <View style={{ width: 20, alignItems: 'center' }}>
              <View style={{
                width: 10, height: 10, borderRadius: 5,
                backgroundColor: step.current ? colors.accent : step.done ? colors.statusSuccess : colors.border,
              }} />
              {i < lastIndex ? (
                <View style={{ width: 2, height: 16, backgroundColor: step.done ? colors.statusSuccess : colors.border }} />
              ) : null}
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
              <Feather name="check" size={12} color={colors.statusSuccess} />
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
