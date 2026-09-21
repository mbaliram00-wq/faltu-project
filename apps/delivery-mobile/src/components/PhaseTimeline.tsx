/**
 * PhaseTimeline — the delivery's real progress (§23).
 *
 * Steps advance only when the server reports a new status or the rider marks a
 * local arrival waypoint. Nothing here animates on its own.
 */
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { TIMELINE } from '../lib/delivery';
import { toneColors } from './ui';

export function PhaseTimeline({
  index,
  theme,
  failed,
}: {
  /** Index into TIMELINE from `timelineIndex`. */
  index: number;
  theme: FaltuTheme;
  /** The delivery ended in failure — the tail is marked, not silently completed. */
  failed?: boolean;
}) {
  const done = toneColors(failed ? 'error' : 'success', theme.colors);
  const pending = toneColors('neutral', theme.colors);

  return (
    <View style={styles.wrap} accessibilityLabel={`Progress step ${index + 1} of ${TIMELINE.length}`}>
      <View style={styles.rail}>
        {TIMELINE.map((step, i) => {
          const reached = i <= index;
          const isLast = i === TIMELINE.length - 1;
          return (
            <View key={step.key} style={styles.col}>
              <View style={styles.dotRow}>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: reached ? done.fg : theme.colors.surfaceLow,
                      borderColor: reached ? done.fg : theme.colors.borderStrong,
                    },
                  ]}
                />
                {!isLast ? (
                  <View style={[styles.line, { backgroundColor: i < index ? done.fg : theme.colors.border }]} />
                ) : null}
              </View>
              <Text
                style={[styles.label, { color: reached ? theme.colors.text : theme.colors.textMuted }]}
                numberOfLines={2}
              >
                {step.label}
              </Text>
            </View>
          );
        })}
      </View>
      {failed ? (
        <View style={styles.failedRow}>
          <Feather name="x-circle" size={13} color={done.fg} />
          <Text style={[styles.failedText, { color: done.fg }]}>Ended without delivery</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  rail: { flexDirection: 'row' },
  col: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  dotRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  line: { flex: 1, height: 2 },
  label: { fontSize: 9, marginTop: 4, lineHeight: 12 },
  failedRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  failedText: { fontSize: 11, fontWeight: '700' },
});
