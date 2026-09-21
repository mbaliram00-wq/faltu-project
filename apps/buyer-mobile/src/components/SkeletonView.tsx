import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export type SkeletonBlockKind = 'text' | 'heading' | 'image' | 'button' | 'avatar' | 'divider';

export interface SkeletonBlock {
  kind: SkeletonBlockKind;
  widthRatio: number;
  heightPx: number;
}

interface SkeletonBlockItemProps {
  block: SkeletonBlock;
}

function SkeletonBlockItem({ block }: SkeletonBlockItemProps) {
  const { colors } = useTheme();
  const A = Animated as any;
  const shimmer = useRef<any>(new A.Value(0)).current;

  useEffect(() => {
    const loop = A.loop(
      A.sequence([
        A.timing(shimmer, { toValue: 1, duration: 900, useNativeDriver: true }),
        A.timing(shimmer, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);

  const opacity = shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.8] });
  const baseStyle: object = {
    height: block.heightPx,
    borderRadius: block.kind === 'divider' ? 0 : 8,
    backgroundColor: colors.skeletonBase,
  };

  const widthStyle: object =
    block.kind === 'image' || block.kind === 'divider' || block.widthRatio >= 1
      ? { width: '100%' }
      : { width: `${block.widthRatio * 100}%` };

  if (block.kind === 'avatar') {
    return (
      <Animated.View
        style={[
          styles.block,
          baseStyle,
          { width: block.heightPx, borderRadius: block.heightPx / 2, opacity },
        ]}
      />
    );
  }

  return (
    <Animated.View style={[styles.block, baseStyle, widthStyle, { opacity }]} />
  );
}

interface SkeletonViewProps {
  blocks: SkeletonBlock[];
  count?: number;
}

export function SkeletonView({ blocks, count = 1 }: SkeletonViewProps) {
  return (
    <View style={{ gap: 8 }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={{ gap: 6 }}>
          {blocks.map((b, j) => (
            <SkeletonBlockItem key={j} block={b} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginBottom: 6 },
});
