import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export type SkeletonBlockKind = 'text' | 'heading' | 'image' | 'button' | 'avatar' | 'divider';

export interface SkeletonBlock {
  kind: SkeletonBlockKind;
  widthRatio: number;
  heightPx: number;
}

interface SkeletonBlockItemProps {
  block: SkeletonBlock;
  shimmer: any;
  animate: boolean;
}

function SkeletonBlockItem({ block, shimmer, animate }: SkeletonBlockItemProps) {
  const { colors, radius, space } = useTheme();

  const opacity = animate
    ? shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.8] })
    : 0.6;
  const kindRadius =
    block.kind === 'divider' ? radius.none
    : block.kind === 'image' ? radius.md
    : block.kind === 'button' ? radius.sm
    : radius.xs;
  const baseStyle: object = {
    height: block.heightPx,
    borderRadius: block.kind === 'avatar' ? block.heightPx / 2 : kindRadius,
    backgroundColor: colors.skeletonBase,
  };

  const widthStyle: object =
    block.kind === 'image' || block.kind === 'divider' || block.widthRatio >= 1
      ? { width: '100%' }
      : { width: `${block.widthRatio * 100}%` };

  if (block.kind === 'avatar') {
    return (
      <Animated.View style={[baseStyle, { width: block.heightPx, opacity }]} />
    );
  }

  return (
    <Animated.View style={[baseStyle, widthStyle, { opacity }]} />
  );
}

interface SkeletonViewProps {
  blocks: SkeletonBlock[];
  count?: number;
}

export function SkeletonView({ blocks, count = 1 }: SkeletonViewProps) {
  const { space } = useTheme();
  const A = Animated as any;
  const shimmer = useRef<any>(new A.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled: boolean) => { if (mounted) setReduceMotion(enabled); })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = A.loop(
      A.sequence([
        A.timing(shimmer, { toValue: 1, duration: 900, useNativeDriver: true }),
        A.timing(shimmer, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion]);

  const animate = !reduceMotion;

  return (
    <View style={{ gap: space.xs }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={{ gap: space['2xs'] + 2 }}>
          {blocks.map((b, j) => (
            <SkeletonBlockItem key={j} block={b} shimmer={shimmer} animate={animate} />
          ))}
        </View>
      ))}
    </View>
  );
}
