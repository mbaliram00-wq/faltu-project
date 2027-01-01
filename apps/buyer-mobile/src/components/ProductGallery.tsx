/**
 * ProductGallery — paging image gallery for the PDP hero.
 * Renders nothing when there is at most one image: single-image products
 * keep the plain hero in ProductDetailScreen (no pagination furniture).
 * No image analytics: there is no full-screen lightbox, so the plan's
 * `pdp.image_open` event has no honest trigger. Add it with the lightbox.
 */
import React, { useState } from 'react';
import { ScrollView, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';

/** Backend paths are relative; absolute URLs pass through untouched. */
export function productImageUri(path: string): string {
  return /^https?:\/\//i.test(path) ? path : apiBaseUrl() + path;
}

interface ProductGalleryProps {
  /** Paths/URLs; caller passes [] or 1 item to hide the gallery. */
  images: string[];
  title: string;
  height?: number;
}

export function ProductGallery({ images, title, height = 240 }: ProductGalleryProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});

  const onMomentumEnd = (e: { nativeEvent: { contentOffset: { x: number } } }) => {
    if (width <= 0) return;
    const x = e.nativeEvent.contentOffset.x;
    setIndex(Math.min(images.length - 1, Math.max(0, Math.round(x / width))));
  };

  if (images.length <= 1) return null;

  if (width <= 0) {
    return (
      <View
        onLayout={(e: { nativeEvent: { layout: { width: number } } }) =>
          setWidth(e.nativeEvent.layout.width)
        }
        style={{ height, backgroundColor: colors.skeletonBase, borderRadius: radius.lg }}
      />
    );
  }

  return (
    <View
      testID="product-gallery"
      onLayout={(e: { nativeEvent: { layout: { width: number } } }) =>
        setWidth(e.nativeEvent.layout.width)
      }
    >
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumEnd}
        scrollEventThrottle={16}
      >
        {images.map((uri, i) => (
          <View key={`${uri}-${i}`} style={{ width, height }}>
            {failed[i] ? (
              <View style={[styles.fallback, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}>
                <View style={[styles.fallbackBox, { backgroundColor: colors.surfaceLow, borderRadius: radius.md }]} />
              </View>
            ) : (
              <Image
                source={{ uri: productImageUri(uri) }}
                style={{ width, height, borderRadius: radius.lg, backgroundColor: colors.skeletonBase }}
                contentFit="cover"
                transition={200}
                accessibilityLabel={t('product.imageAlt').replace('{title}', title).replace('{index}', String(i + 1)).replace('{total}', String(images.length))}
                onError={() => setFailed((f) => ({ ...f, [i]: true }))}
              />
            )}
          </View>
        ))}
      </ScrollView>
      <View
        style={[styles.dots, { gap: space.xs }]}
        accessibilityLabel={t('product.imagesA11y')}
      >
        {images.map((_, i) => (
          <TouchableOpacity
            key={i}
            testID={`product-gallery-dot-${i}`}
            onPress={() => setIndex(i)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('product.showImage').replace('{index}', String(i + 1)).replace('{total}', String(images.length))}
            accessibilityState={{ selected: i === index }}
            style={[
              styles.dot,
              {
                backgroundColor: i === index ? colors.accent : colors.border,
                borderRadius: 4,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
  },
  dot: {
    width: 8,
    height: 8,
  },
  fallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackBox: {
    width: 64,
    height: 64,
  },
});
