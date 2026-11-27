import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';

export type SkeletonBlockKind = 'text' | 'heading' | 'image' | 'button' | 'avatar' | 'divider';

export interface SkeletonBlock {
  kind: SkeletonBlockKind;
  widthRatio: number;
  heightPx: number;
}

function SkeletonBlockItem({ block }: { block: SkeletonBlock }) {
  const { colors, radius } = useTheme();
  const kindRadius =
    block.kind === 'divider' ? radius.none
    : block.kind === 'image' ? radius.md
    : block.kind === 'button' ? radius.sm
    : radius.xs;
  const width: ViewStyle['width'] = block.kind === 'avatar'
    ? block.heightPx
    : block.kind === 'image' || block.kind === 'divider' || block.widthRatio >= 1
      ? '100%'
      : `${block.widthRatio * 100}%`;
  return (
    <View style={{
      width,
      height: block.heightPx,
      borderRadius: block.kind === 'avatar' ? block.heightPx / 2 : kindRadius,
      backgroundColor: colors.skeletonBase,
      opacity: 0.6,
    }} />
  );
}

interface SkeletonViewProps {
  blocks: SkeletonBlock[];
  count?: number;
}

/** Static placeholders avoid indefinite native animation work and honor
 * reduced-motion preferences without waiting for an asynchronous read. */
export function SkeletonView({ blocks, count = 1 }: SkeletonViewProps) {
  const { space } = useTheme();
  const { t } = useLocale();
  return (
    <View
      style={{ gap: space.xs }}
      accessible
      accessibilityLabel={t('profile.loading')}
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: space.xs }}>
        {Array.from({ length: count }).map((_, i) => (
          <View key={i} style={{ gap: space['2xs'] + 2 }}>
            {blocks.map((block, j) => <SkeletonBlockItem key={j} block={block} />)}
          </View>
        ))}
      </View>
    </View>
  );
}
