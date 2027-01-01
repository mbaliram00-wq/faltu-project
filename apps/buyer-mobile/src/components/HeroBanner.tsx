/**
 * HeroBanner — paged promo carousel at the top of Home.
 * Slides are text/gradient cards (no remote assets): accent-deep base with a
 * soft highlight, tappable, with page dots.
 * ponytail: no auto-advance — the 4s timer raced taps (finger lands on the
 * slide that slid under it; seen in E2E and reproducible by users). If product
 * insists, restore with pause-on-touch AND pause-on-blur, not a bare interval.
 */
import React, { useRef, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';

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
  const { width, fontScale } = useWindowDimensions();
  return <HeroBannerContent key={JSON.stringify([width, slides.map((slide) => slide.id)])} slides={slides} onPress={onPress} width={width} largeText={fontScale >= 1.3} />;
}

function HeroBannerContent({ slides, onPress, width, largeText }: HeroBannerProps & { width: number; largeText: boolean }) {
  const { colors, radius, space, isDark } = useTheme();
  const { t } = useLocale();
  const [page, setPage] = useState(0);
  // Structural type: RN's ScrollView ref type fights the ElementRef here.
  const scroller = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void }>(null);
  const cardWidth = Math.max(1, Math.min(width - 32, 928));
  const interval = cardWidth + space.sm;

  if (slides.length === 0) return null;

  // Swipe-only paging is unusable for switch control / TV / remote and is the
  // flakiest surface in E2E: a drag that starts outside the card, or stops
  // short of the snap interval, springs back with no feedback. The dots are
  // the escape hatch — real buttons that both scroll and track `page`.
  const goTo = (i: number) => {
    setPage(i);
    scroller.current?.scrollTo({ x: i * interval, animated: true });
  };

  const bg = isDark ? colors.accentDeep : colors.accent;
  const highlight = isDark ? colors.accent : colors.accentStrong;
  const actionForeground = colors.accent;

  return (
    <View style={{ marginTop: space.xs }}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        decelerationRate="fast"
        contentContainerStyle={{ gap: space.sm }}
        onMomentumScrollEnd={(e: any) => {
          const x = e?.nativeEvent?.contentOffset?.x ?? 0;
          setPage(Math.max(0, Math.min(slides.length - 1, Math.round(x / interval))));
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
              { width: cardWidth, backgroundColor: bg, borderRadius: radius.md, padding: space.sm },
            ]}
            testID={`home-hero-${slide.id}`}
            accessibilityRole="button"
            accessibilityLabel={[slide.title, slide.subtitle, slide.cta].filter(Boolean).join('. ')}
          >
            <View accessible={false} style={[styles.blob, { backgroundColor: highlight }]} />
            <View style={styles.body}>
              {slide.eyebrow ? (
                <Text style={[type.caption, { color: colors.textOnAccentMuted, letterSpacing: 1 }]}>
                  {slide.eyebrow.toUpperCase()}
                </Text>
              ) : null}
              <Text style={[type.section, { color: colors.textOnAccent, marginTop: 2 }]} numberOfLines={largeText ? undefined : 2}>
                {slide.title}
              </Text>
              {slide.subtitle ? (
                <Text style={[type.caption, { color: colors.textOnAccentMuted, marginTop: 2 }]} numberOfLines={largeText ? undefined : 2}>
                  {slide.subtitle}
                </Text>
              ) : null}
              {slide.cta ? (
                <View style={[styles.cta, { backgroundColor: colors.surface, borderRadius: radius.sm }]}>
                  <Text style={[type.label, { color: actionForeground, flexShrink: 1 }]}>{slide.cta}</Text>
                  <Feather name="arrow-right" size={14} color={actionForeground} accessible={false}  importantForAccessibility="no" />
                </View>
              ) : null}
            </View>
            {slide.icon && !largeText ? (
              <View style={[styles.iconWrap, { backgroundColor: colors.surface }]}>
                <Feather name={slide.icon} size={20} color={actionForeground} accessible={false}  importantForAccessibility="no" />
              </View>
            ) : null}
          </TouchableOpacity>
        ))}
      </ScrollView>

      {slides.length > 1 ? (
        <View style={styles.dots}>
          {slides.map((s, i) => (
            <TouchableOpacity
              key={s.id}
              testID={`home-hero-dot-${i}`}
              onPress={() => goTo(i)}
              accessibilityRole="button"
              accessibilityLabel={t('home.goToSlide').replace('{index}', String(i + 1)).replace('{total}', String(slides.length)).replace('{title}', s.title)}
              accessibilityState={{ selected: i === page }}
              style={styles.dotHit}
            >
              <View
                style={[
                  styles.dot,
                  { backgroundColor: i === page ? colors.accent : colors.borderStrong },
                  i === page && styles.dotActive,
                ]}
              />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 96,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  blob: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    right: -36,
    top: -48,
    opacity: 0.22,
  },
  body: { flex: 1 },
  cta: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: MIN_TAP_TARGET,
    marginTop: 8,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
  // Tap target >= MIN_TAP_TARGET tall while the visible dot stays 6dp.
  dotHit: {
    minHeight: MIN_TAP_TARGET,
    minWidth: MIN_TAP_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotActive: { width: 18 },
});
