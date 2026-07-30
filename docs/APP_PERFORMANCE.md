# App Performance Strategy

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


Centralized performance budgets and optimization strategy for all WerOne mobile apps.

## Performance Budgets

| Metric | Mobile Target | Web Target | Measurement |
|---|---|---|---|
| Cold start (fresh install) | < 2.0s | < 1.5s | `expo-start` trace + Sentry transaction `app.startup` |
| Warm start (background→foreground) | < 500ms | < 300ms | Sentry transaction `app.resume` |
| Screen transition (p95) | < 300ms | < 200ms | Sentry span `screen.transition` |
| JS bundle size (production) | < 15MB | < 500KB | Metro `--bundle-output` size check in CI |
| Image load (4G, p95) | < 1.0s | < 800ms | Sentry span `image.load` |
| Time to interactive | < 3.0s | < 2.0s | Lighthouse (web), custom metric (mobile) |
| FPS (scroll) | 55+ | 55+ | `useFrameCallback` / `requestAnimationFrame` tracking |
| Memory (peak) | < 200MB on mid-range devices | < 100MB | Hermes `global.gc()` + heap snapshots |

## Startup Optimization

| Technique | What it does | When |
|---|---|---|
| Hermes engine | Precompiled bytecode instead of JIT — faster startup, smaller binary | Stage 1 (default with Expo SDK 52+) |
| Metro inline requires | Defers `require()` calls until first use — only loads what's needed on screen | Stage 1 |
| Bundle splitting | Route-based lazy loading via `React.lazy()` + `Suspense` | Stage 2 |
| Deferred rendering | Show skeleton first, hydrate visible content, then below-fold content | Stage 1 |
| Font preloading | `useFonts` from `expo-font` during splash screen | Stage 1 |
| Minimal splash → first paint | Splash screen is a plain PNG — no JS execution during display | Stage 1 |

## Image Loading

| App Type | Strategy | Implementation |
|---|---|---|
| Mobile | Progressive JPEG + blurhash preview + `expo-image` cache | `expo-image` with `placeholder={blurhash}`, `cachePolicy="memory-disk"` |
| Web | `loading="lazy"` + `srcSet` responsive images + WebP | Standard HTML + Next.js `Image` component |

All images are served from a CDN with width/height parameters. `expo-image` handles disk caching with 200-entry LRU. Blurhash placeholders are generated server-side at product image upload time (41-char base83 string, < 50 bytes).

## Animation Guidelines

| Principle | Rule |
|---|---|
| GPU-driven | Use `react-native-reanimated` shared values + worklets — never `useState` for animations |
| Frame budget | 16ms per frame (60fps). Animate only transforms (translate/scale/rotate) + opacity |
| Avoid layout animation | `useAnimatedStyle` with `position: absolute` avoids layout thrashing |
| List animations | `FlashList` with `estimatedItemSize` — never `Animated.FlatList` |
| Gesture tracking | `GestureHandler` + `react-native-reanimated` — never PanResponder |

## Bundle Size Monitoring

CI gate warns at > 12MB, blocks at > 15MB. Tracked via:

```bash
npx react-native bundle --platform ios --dev false --entry-file index.js --bundle-output /tmp/bundle.js
stat -f%z /tmp/bundle.js
```

## FPS / Jank Monitoring

| Tool | What it monitors | Threshold |
|---|---|---|
| Sentry spans | Screen transition duration | > 500ms → warn, > 1s → error |
| `useFrameCallback` | Scroll FPS (reanimated worklet) | < 50fps for > 1s → send event |
| `InteractionManager.runAfterInteractions` | Post-animation callback delay | > 100ms → log |
| Custom `FpsMonitor` component | Dev-only overlay showing current FPS | N/A — dev tool only |

Jank events are sampled: 1% of sessions track every frame drop, 10% track intermittent, 100% track transitions > 1s.

## Related Documents

- Per-app budgets: buyer-app.md, delivery-app.md, etc. (individual app docs)
- Image CDN strategy: ARCHITECTURE.md
- Animation library: react-native-reanimated 4.x (APP_ARCHITECTURE.md)
