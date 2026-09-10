import React from 'react';
import { View, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import type { TrackingTimeline } from '../utils/trackingTimeline';
export type { TrackingStepId, TrackingStep, TrackingTimeline } from '../utils/trackingTimeline';
export { trackingTimeline } from '../utils/trackingTimeline';

interface TrackingTimelineViewProps {
  timeline: TrackingTimeline;
}

export function TrackingTimelineView({ timeline }: TrackingTimelineViewProps) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 0 }}>
      {timeline.steps.map((step, i) => (
        <View key={step.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
          <View style={{ width: 20, alignItems: 'center' }}>
            {i < timeline.steps.length - 1 ? (
              <View style={{ width: 2, height: 16, backgroundColor: step.done ? colors.statusSuccess : colors.border }} />
            ) : null}
            <View style={{
              width: 10, height: 10, borderRadius: 5,
              backgroundColor: step.current ? colors.accent : step.done ? colors.statusSuccess : colors.border,
            }} />
          </View>
          <Text style={{
            fontSize: 13,
            fontWeight: step.current ? '700' : '400',
            color: step.current ? colors.text : step.done ? colors.statusSuccess : colors.textMuted,
          }}>
            {step.label}
          </Text>
          {step.current ? (
            <Feather name="loader" size={12} color={colors.accent} />
          ) : step.done ? (
            <Feather name="check" size={12} color={colors.statusSuccess} />
          ) : null}
        </View>
      ))}
    </View>
  );
}
