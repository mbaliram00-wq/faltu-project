/**
 * HeroBanner — paged promo carousel at the top of Home.
 * Slides are text/gradient cards (no remote assets): accent-deep base with a
 * soft highlight, auto-advance every 4s, tappable, with page dots.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { elevation } from '../theme/elevation';

export interface HeroSlide {
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  cta?: string;
  icon?: React.ComponentProps<typeof Feather>['name'];
}

interface HeroBannerProps {
  slides: HeroSlide[];
  onPress: (slide: HeroSlide) => void;
}

export function HeroBanner({ slides, onPress }: HeroBannerProps) {
  const { colors, radius, space, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const scroller = useRef<any>(null);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const cardWidth = Math.min(width - 32, 928);

  useEffect(() => {
    if (slides.length < 2 || paused) return;
    const timer = setInterval(() => {
      setPage((prev) => {
        const next = (prev + 1) % slides.length;
        scroller.current?.scrollTo?.({ x: next * (cardWidth + space.sm), animated: true });
        return next;
      });
    }, 4000);
    return () => clearInterval(timer);
  }, [slides.length, paused, cardWidth, space.sm]);

  if (slides.length === 0) return null;

  const bg = isDark ? colors.accentDeep : colors.accent;
  const highlight = isDark ? colors.accent : colors.accentStrong;

  return (
    <View style={{ marginTop: space.xs }}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + space.sm}
        decelerationRate="fast"
        contentContainerStyle={{ gap: space.sm }}
        onScrollBeginDrag={() => setPaused(true)}
        onMomentumScrollEnd={(e: any) => {
          const x = e?.nativeEvent?.contentOffset?.x ?? 0;
          setPage(Math.round(x / (cardWidth + space.sm)));
        }}
        scrollEventThrottle={16}
      >
        {slides.map((slide) => (
          <TouchableOpacity
            key={slide.id}
            activeOpacity={0.9}
            onPress={() => onPress(slide)}
            style={[
              styles.card,
              elevation(colors.shadow, 'raised'),
              { width: cardWidth, backgroundColor: bg, borderRadius: radius.lg, padding: space.md },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`${slide.title}${slide.subtitle ? `. ${slide.subtitle}` : ''}`}
          >
            <View style={[styles.blob, { backgroundColor: highlight }]} />
            <View style={styles.body}>
              {slide.eyebrow ? (
                <Text style={[type.caption, { color: colors.textOnAccentMuted, letterSpacing: 1 }]}>
                  {slide.eyebrow.toUpperCase()}
                </Text>
              ) : null}
              <Text style={[type.title, { color: colors.textOnAccent, marginTop: 2 }]} numberOfLines={2}>
                {slide.title}
              </Text>
              {slide.subtitle ? (
                <Text style={[type.caption, { color: colors.textOnAccentMuted, marginTop: 4 }]} numberOfLines={2}>
                  {slide.subtitle}
                </Text>
              ) : null}
              {slide.cta ? (
                <View style={[styles.cta, { backgroundColor: colors.surface, borderRadius: radius.sm }]}>
                  <Text style={[type.label, { color: colors.accentDeep }]}>{slide.cta}</Text>
                  <Feather name="arrow-right" size={14} color={colors.accentDeep} />
                </View>
              ) : null}
            </View>
            {slide.icon ? (
              <View style={[styles.iconWrap, { backgroundColor: colors.textOnAccentMuted }]}>
                <Feather name={slide.icon} size={30} color={bg} />
              </View>
            ) : null}
          </TouchableOpacity>
        ))}
      </ScrollView>

      {slides.length > 1 ? (
        <View style={styles.dots}>
          {slides.map((s, i) => (
            <View
              key={s.id}
              style={[
                styles.dot,
                { backgroundColor: i === page ? colors.accent : colors.borderStrong },
                i === page && styles.dotActive,
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 148,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  blob: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    right: -50,
    top: -60,
    opacity: 0.35,
  },
  body: { flex: 1 },
  cta: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 36,
    marginTop: 12,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.9,
    marginLeft: 12,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    minHeight: MIN_TAP_TARGET / 2,
    alignItems: 'center',
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotActive: { width: 18 },
});
