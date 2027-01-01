/**
 * SearchScreen — Phase 2.
 * Debounced cross-store search (250ms) with ProductTile grid.
 * Empty / loading / no-results states.
 * AD-06: search state extracted to SearchContext.
 *
 * Global search results span stores: cart adds and favorites use the
 * item's own storeId; filters (sort/price/stock/brand) are applied
 * server-side via SearchContext.filters. Grocery + idle query shows a
 * "Buy again" rail from recent orders instead of the placeholder.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { useSearch } from '../state/SearchContext';
import { useService } from '../state/ServiceContext';
import { useFavorites } from '../state/FavoritesContext';
import { useCatalog } from '../state/CatalogContext';
import { useHome } from '../state/HomeContext';
import { useLocation } from '../state/LocationContext';
import { searchOutletAvailabilityFor, type SearchOutletAvailability } from '../utils/searchOutletAvailability';

import { ProductTile } from '../components/ProductTile';
import { RestaurantCard } from '../components/RestaurantCard';
import { LocationBar } from '../components/LocationBar';
import { FiltersSheet } from '../components/FiltersSheet';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { logEvent } from '../observability/logger';
import { maxContentWidth, productGridColumns, productTileWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { parseSearchIntent, parseShoppingList, intentSummary } from '@faltu/buyer-app';
import { useAI } from '../hooks/useAI';
import { useVoiceSession } from '../voice/useVoiceSession';
import { useLocale } from '../i18n/LocaleProvider';
import { overlayVisible, type VoiceErrorCode } from '../voice/types';
import { resolveVoiceLocale } from '../voice/locale';
import { buyAgainProducts } from '../utils/groceryHome';
import { searchTrendingFor } from '../utils/searchSuggestions';



const SEARCH_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
];


export function SearchScreen() {
  const { colors, space } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const {
    query,
    setQuery,
    category,
    setCategory,
    filters,
    setFilters,
    products,
    categories,
    loading,
    refreshing,
    hasMore,
    loadingMore,
    recentSearches,
    stores,
    deliveryByStore,
    retryOutletAvailability,
    status,
    corrected,
    loadMore,
    refresh,
    clearQuery,
    commitRecent,
    clearRecents,
  } = useSearch();
  const { favorites, toggleFavorite, refresh: refreshFavorites } = useFavorites();
  const { cartItems, setQty, adjustQty, removeFromCart, cartCount } = useCart();
  // Store fallback is unused — global results always pass their own storeId.
  const { handleAddToCart, dialog } = useCartConflict('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { config, mode } = useService();
  const { lat, lng } = useLocation();
  const hasDeliveryPin = lat != null && lng != null;
  const { products: catalogProducts } = useCatalog();
  const { recentOrders } = useHome();
  const { width: viewportWidth } = useWindowDimensions();
  const tileW = useMemo(() => productTileWidth(), [viewportWidth]);
  const cols = useMemo(() => productGridColumns(), [viewportWidth]);

  // Deep link / Home chip: prefill the query and run the search.
  // `voice` = nonce from the Home mic entry — each tap changes it so the
  // auto-start below re-fires even while this screen stays mounted.
  const routeParams = route.params as { q?: string; focus?: boolean; voice?: number } | undefined;
  const routeQuery = routeParams?.q;
  useEffect(() => {
    if (!routeQuery) return;
    setQuery(routeQuery);
  }, [routeQuery, setQuery]);

  const onRefresh = useCallback(() => {
    void Promise.all([refresh(), refreshFavorites()]);
  }, [refresh, refreshFavorites]);

  const ai = useAI();
  const { locale, t } = useLocale();
  const deliveryLabelFor = (state: SearchOutletAvailability) => {
    switch (state) {
      case 'available': return t('search.deliveryAvailable');
      case 'unavailable': return t('search.deliveryUnavailable');
      case 'checking': return t('search.deliveryChecking');
      default: return hasDeliveryPin ? t('search.deliveryUnknown') : t('search.deliverySetAddress');
    }
  };
  const voiceErrorCopy: Record<VoiceErrorCode, string> = {
    'no-speech': t('search.voiceErrorNoSpeech'),
    'speech-timeout': t('search.voiceErrorQuiet'),
    'not-allowed': t('search.voiceErrorMic'),
    'language-not-supported': t('search.voiceErrorLanguage'),
    network: t('search.voiceErrorNetwork'),
    'service-not-allowed': t('search.voiceErrorService'),
    busy: t('search.voiceErrorBusy'),
    nomatch: t('search.voiceErrorNoSpeech'),
    unknown: t('search.voiceErrorUnknown'),
    aborted: '',
  };
  const voiceLocale = resolveVoiceLocale(locale);
  const voice = useVoiceSession({
    lang: voiceLocale.recognizerLocale,
    confirmBeforeCommit: voiceLocale.requiresTranscriptReview,
    onCommit: (text) => {
      setQuery(text);
      commitRecent(text);
      // Ecosystem seam (ECOSYSTEM_SERVICES :3029): server-side intent is
      // observational — the local parse above stays source of truth.
      void ai.voiceIntent(text);
    },
  });

  // Home mic entry (spec Surface 1): land here and start listening directly.
  const voiceNonce = routeParams?.voice;
  useEffect(() => {
    if (!voiceNonce) return;
    voice.start();
  }, [voiceNonce, voice.start]);

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      try {
        await setQty(productId, next);
        if (next === 0) toast('info', t('cart.removed'));
      } catch {
        toast('error', t('cart.qtyUpdateFailed'));
      }
    },
    [setQty, t],
  );
  const handleAdjustQty = useCallback(
    async (productId: string, delta: number) => {
      try {
        await adjustQty(productId, delta);
      } catch {
        toast('error', t('cart.qtyUpdateFailed'));
      }
    },
    [adjustQty, t],
  );

  const handleRemoveFromCart = useCallback(
    async (productId: string) => {
      try {
        await removeFromCart(productId);
        toast('info', t('cart.removed'));
      } catch {
        toast('error', t('cart.removeFailed'));
      }
    },
    [removeFromCart, t],
  );

  const handleToggleFavorite = useCallback(
    async (productId: string, itemStoreId: string) => {
      if (!itemStoreId) return;
      // The favorites session can roll back or skip a mutation without rejecting.
      // Let its authoritative state drive the heart instead of claiming success.
      await toggleFavorite(itemStoreId, productId);
    },
    [toggleFavorite],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const shoppingList = query.trim() ? parseShoppingList(query) : [];
  const intent = query.trim() ? parseSearchIntent(query) : null;
  const brands = useMemo(
    () => Array.from(new Set(products.map((p: any) => p.brand).filter(Boolean))).slice(0, 20) as string[],
    [products],
  );
  const activeFilterCount =
    (filters.sort !== 'relevance' ? 1 : 0) + (filters.inStockOnly ? 1 : 0) +
    (filters.maxPricePaisa != null ? 1 : 0) + filters.brands.length;
  // Server already scoped store hits to q (cap 8); only guard the noise floor.
  const qMatch = (intent?.text || query).trim().toLowerCase();
  const shownStores = qMatch.length >= 2 ? stores.slice(0, 5) : [];
  const hasUnknownDeliveryEligibility = hasDeliveryPin && [...new Set([
    ...shownStores.map((store: any) => String(store.id ?? '')).filter(Boolean),
    ...products.map((product: any) => String(product.storeId ?? '')).filter(Boolean),
  ])].some((storeId) => searchOutletAvailabilityFor(deliveryByStore, storeId, true) === 'unknown');

  // Idle grocery: rail of recently ordered products still in the catalog.
  const buyAgain = useMemo(
    () =>
      mode === 'grocery' && !query.trim() && recentOrders.length > 0
        ? buyAgainProducts(catalogProducts, recentOrders, 5)
        : [],
    [mode, query, recentOrders, catalogProducts],
  );

  const statusText = status;
  const showError = Boolean(statusText) && !loading && !refreshing && !loadingMore;
  const noResults = Boolean(
    (query.trim().length >= 2 || category) &&
      !loading && !refreshing &&
      !showError &&
      products.length === 0 &&
      shownStores.length === 0,
  );
  const [aiSummary, setAiSummary] = useState('');
  const { suggest } = ai;

  // Ask for a lightweight query suggestion only after a successful empty search.
  // Do not make another network/AI request when the catalog itself is offline.
  useEffect(() => {
    const q = query.trim();
    if (!noResults || !q) {
      setAiSummary('');
      return;
    }
    let cancelled = false;
    void suggest(q)
      .then((r) => {
        if (!cancelled && r.text) setAiSummary(r.text);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [noResults, query, suggest]);

  const header = (
    <>
      <LocationBar />
      <Text style={styles.title}>{t('search.title')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput
          style={[styles.input, { minHeight: MIN_TAP_TARGET, flex: 1 }]}
          value={query}
          onChangeText={(text: string) => setQuery(text)}
          placeholder={config.searchPlaceholder}
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
          testID="search-input"
          autoFocus={Boolean(routeParams?.focus || routeQuery)}
          accessibilityLabel={config.searchPlaceholder}
          accessibilityRole="search"
          accessibilityState={{ busy: loading }}
          returnKeyType="search"
          onSubmitEditing={() => {
            commitRecent();
            void refresh();
          }}
        />
        {query ? (
          <TouchableOpacity onPress={() => clearQuery()} testID="search-clear" accessibilityRole="button" accessibilityLabel={t('search.clear')} style={{ minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', alignItems: 'center' }}>
            <Feather name="x" size={20} color={colors.textMuted} importantForAccessibility="no" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={voice.start}
          testID="voice-mic"
          accessibilityRole="button"
          accessibilityLabel={t('search.searchByVoice')}
          style={[styles.filterBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Feather name="mic" size={18} color={colors.accent} importantForAccessibility="no" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setFiltersOpen(true)}
          testID="search-filter"
          accessibilityRole="button"
          accessibilityLabel={`${t('search.sortAndFilter')}${activeFilterCount ? ', ' + t('search.activeOptions').replace('{count}', String(activeFilterCount)) : ''}`}
          style={[styles.filterBtn, { borderColor: activeFilterCount ? colors.accent : colors.border, backgroundColor: activeFilterCount ? colors.accentPale : colors.surface }]}
        >
          <Feather name="sliders" size={18} color={activeFilterCount ? colors.accentDeep : colors.textSecondary} importantForAccessibility="no" />
            {activeFilterCount ? (
              <View testID="search-filter-badge" style={[styles.filterBadge, { backgroundColor: colors.accent }]}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
        {voiceLocale.disclosure ? (
          <Text
            testID="voice-locale-disclosure"
            style={[type.caption, { color: colors.textMuted, marginTop: 6 }]}
          >
            {t('search.bhojpuriFallbackDisclosure')}
          </Text>
        ) : null}

        {overlayVisible(voice.state.status) ? (
          <View
            style={styles.voicePanel}
            testID="voice-panel"
            accessibilityLiveRegion="none"
            accessibilityRole="alert"
          >
            {voice.state.status === 'requesting_permission' || voice.state.status === 'starting' ? (
              <View style={styles.voiceRow} testID="voice-status">
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={styles.voiceText} accessibilityLiveRegion="polite">{t('search.ready')}</Text>
              </View>
            ) : null}

            {voice.state.status === 'listening' ? (
              <View testID="voice-status">
                <View style={styles.voiceRow}>
                  <Feather name="mic" size={16} color={colors.accent} importantForAccessibility="no" />
                  <Text
                    style={[styles.voiceText, voice.state.partial ? undefined : styles.voiceMuted]}
                    numberOfLines={2}
                    accessibilityLiveRegion="polite"
                  >
                    {voice.state.partial || t('search.listening')}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={voice.cancel}
                  testID="voice-stop"
                  accessibilityRole="button"
                  accessibilityLabel={t('search.stopVoice')}
                  style={styles.voiceBtn}
                >
                  <Feather name="square" size={12} color={colors.textOnAccentPrimary} importantForAccessibility="no" />
                  <Text style={styles.voiceBtnText}>{t('search.stop')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {voice.state.status === 'finalizing' ? (
              <View style={styles.voiceRow} testID="voice-status">
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={styles.voiceText} accessibilityLiveRegion="polite">{t('search.searching')}</Text>
              </View>
            ) : null}

            {voice.state.status === 'low_confidence' ? (
              <View testID="voice-low-confidence">
                <Text style={styles.voiceText} numberOfLines={3} accessibilityLiveRegion="polite">
                  {voice.state.requiresReview
                    ? t('search.reviewTranscript').replace('{text}', voice.state.finalText)
                    : t('search.uncertainTranscript').replace('{text}', voice.state.finalText)}
                </Text>
                <View style={styles.voiceRow}>
                  <TouchableOpacity
                    onPress={voice.confirm}
                    testID="voice-confirm"
                    accessibilityRole="button"
                    style={styles.voiceBtn}
                  >
                    <Text style={styles.voiceBtnText}>{voice.state.requiresReview ? t('search.useText') : t('search.searchAnyway')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={voice.retry}
                    testID="voice-retry"
                    accessibilityRole="button"
                    style={styles.voiceBtnGhost}
                  >
                    <Text style={styles.voiceBtnGhostText}>{t('search.tryAgain')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setQuery(voice.state.finalText);
                      commitRecent(voice.state.finalText);
                      voice.reset();
                    }}
                    testID="voice-edit"
                    accessibilityRole="button"
                    style={styles.voiceBtnGhost}
                  >
                    <Text style={styles.voiceBtnGhostText}>{t('search.edit')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {voice.state.status === 'denied' ? (
              <View testID="voice-denied">
                <Text style={styles.voiceText} accessibilityLiveRegion="assertive">{voiceErrorCopy['not-allowed']}</Text>
                <TouchableOpacity
                  onPress={voice.reset}
                  testID="voice-dismiss"
                  accessibilityRole="button"
                  style={styles.voiceBtnGhost}
                >
                  <Text style={styles.voiceBtnGhostText}>{t('search.dismiss')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {voice.state.status === 'error' ? (
              <View testID="voice-error">
                <Text style={styles.voiceText} accessibilityLiveRegion="assertive">
                  {voiceErrorCopy[voice.state.errorKind ?? 'unknown']}
                </Text>
                <View style={styles.voiceRow}>
                  <TouchableOpacity
                    onPress={voice.start}
                    testID="voice-retry"
                    accessibilityRole="button"
                    style={styles.voiceBtn}
                  >
                    <Text style={styles.voiceBtnText}>{t('search.tryAgain')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={voice.reset}
                    testID="voice-dismiss"
                    accessibilityRole="button"
                    style={styles.voiceBtnGhost}
                  >
                    <Text style={styles.voiceBtnGhostText}>{t('search.dismiss')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {__DEV__ ? (
              <View style={styles.voiceRow} testID="voice-test-seam">
                <TouchableOpacity
                  onPress={() => voice.send({ type: 'PARTIAL', text: 'but' })}
                  testID="voice-test-partial"
                  style={styles.voiceBtnGhost}
                >
                  <Text style={styles.voiceBtnGhostText}>partial</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => voice.send({ type: 'FINAL', text: 'butter 500ml', confidence: 1 })}
                  testID="voice-test-final"
                  style={styles.voiceBtnGhost}
                >
                  <Text style={styles.voiceBtnGhostText}>final</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => voice.send({ type: 'FINAL', text: 'blurr', confidence: 0.2 })}
                  testID="voice-test-final-low"
                  style={styles.voiceBtnGhost}
                >
                  <Text style={styles.voiceBtnGhostText}>low</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => voice.send({ type: 'ERROR', kind: 'no-speech' })}
                  testID="voice-test-nospeech"
                  style={styles.voiceBtnGhost}
                >
                  <Text style={styles.voiceBtnGhostText}>no-speech</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        ) : null}

      {(() => {
        const terms = (query.trim().length >= 1
          ? recentSearches.filter((s) => s.toLowerCase().startsWith(query.trim().toLowerCase()))
          : recentSearches
        ).slice(0, 5);
        if (terms.length === 0) return null;
        return (
          <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
            {query.trim().length < 1 ? <Text style={[type.caption, styles.status, { color: colors.textMuted }]}>{t('search.recent')}</Text> : null}
            {terms.map((term) => (
              <TouchableOpacity
                key={term}
                // setQuery alone drives the (debounced) fetch. Calling refresh()
                // here too fired a second request with the *previous* query —
                // its response landed after the chip's query and briefly showed
                // results for the wrong term.
                onPress={() => setQuery(term)}
                testID="search-recent-item"
                style={[styles.termChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('search.forTerm').replace('{term}', term)}
              >
                <Text style={[type.caption, { color: colors.text }]}>{term}</Text>
              </TouchableOpacity>
            ))}
            {query.trim().length < 1 ? (
              <TouchableOpacity
                onPress={() => clearRecents()}
                testID="search-clear-recents"
                accessibilityRole="button"
                accessibilityLabel={t('search.clearRecent')}
                style={{ minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <Text style={[type.caption, { color: colors.textMuted, textDecorationLine: 'underline' }]}>{t('search.clear')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })()}

      {buyAgain.length > 0 ? (
        <View style={{ marginTop: 12 }}>
          <Text style={styles.section} accessibilityRole="header">{t('search.buyAgain')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {buyAgain.map((p: any) => (
            <View key={`buy-${String(p.id)}`} testID="search-buy-again-item">
              <ProductTile
                width={tileW}
                product={p}
                cartQty={cartItems[String(p.id)] ?? 0}
                isFavorite={favorites.has(String(p.id))}
                onAdd={() => {
                  logEvent('cart.quick_add', { productId: String(p.id), source: 'search', mode });
                  void handleAddToCart(String(p.id), undefined, String(p.storeId ?? ''));
                }}
                onDec={() => void handleAdjustQty(String(p.id), -1)}
                onInc={() => void handleAdjustQty(String(p.id), 1)}
                onToggleFavorite={() => void handleToggleFavorite(String(p.id), String(p.storeId ?? ''))}
                onPress={() =>
                  (navigation as any).navigate('productDetail', {
                    productId: String(p.id),
                    product: p,
                    storeId: String(p.storeId ?? ''),
                  })
                }
              />
            </View>
          ))}
          </View>
        </View>
      ) : null}

      {loading && products.length === 0 ? (
        <View testID="search-loading" style={{ marginTop: 8 }}>
          <SkeletonView blocks={SEARCH_SKELETON_BLOCKS} />
        </View>
      ) : null}
      {showError ? (
        <Text testID="search-status" style={[type.body, styles.status, { color: colors.statusError }]} accessibilityLiveRegion="polite">
          {t('search.refreshFailed')}
        </Text>
      ) : intent && (intent.budgetPaisa || intent.diets.length || intent.mealTime) ? (
        <Text style={[type.caption, styles.status, { color: colors.statusInfo }]} accessibilityLiveRegion="polite">{intentSummary(intent)}</Text>
      ) : null}
      {showError ? (
        <TouchableOpacity
          onPress={() => void refresh()}
          style={{ alignSelf: 'center', marginTop: 8, minHeight: MIN_TAP_TARGET, justifyContent: 'center' }}
          accessibilityRole="button"
          accessibilityLabel={t('search.retry')}
          testID="search-retry"
        >
          <Text style={[type.label, { color: colors.accent }]}>{t('search.retry')}</Text>
        </TouchableOpacity>
      ) : null}
      {corrected ? (
        <Text
          testID="search-corrected"
          style={[type.caption, styles.status, { color: colors.textMuted }]}
          accessibilityLiveRegion="polite"
        >
          {t('search.showingResultsFor').replace('{query}', corrected)}
        </Text>
      ) : null}

      {categories.length > 0 && (
        <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
          {categories.map((c) => (
            <TouchableOpacity
              key={c.value}
              onPress={() => setCategory(c.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: category === c.value }}
              style={[styles.catChip, { backgroundColor: category === c.value ? colors.accent : colors.surface, borderColor: colors.border }]}
            >
              <Text style={[type.label, { color: category === c.value ? colors.textOnAccentPrimary : colors.text }]}>
                {c.value} ({c.count})
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {shoppingList.length > 1 ? (
        <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
          {shoppingList.map((it) => (
            <TouchableOpacity
              key={it.text}
              onPress={() => setQuery(it.text)}
              style={[styles.termChip, { backgroundColor: colors.accentPale, borderColor: colors.accent }]}
              accessibilityRole="button"
              accessibilityLabel={t('search.forTerm').replace('{term}', it.text)}
            >
              <Text style={[type.caption, { color: colors.accentDeep }]}>
                {it.text}{it.qty != null ? ` ${it.qty}${it.unit ?? ''}` : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {shownStores.length > 0 ? (
        <View style={{ marginTop: 8 }}>
          <Text style={styles.section} accessibilityRole="header">{mode === 'food' ? t('search.restaurants') : t('search.stores')}</Text>
          {shownStores.map((s: any) => {
            const availability = searchOutletAvailabilityFor(deliveryByStore, String(s.id), hasDeliveryPin);
            return (
              <View key={String(s.id)} testID="search-result-restaurant">
                <RestaurantCard
                  store={s}
                  imageUrl={s.imageUrl}
                  deliveryState={availability}
                  deliveryLabel={deliveryLabelFor(availability)}
                  onPress={() => (navigation as any).navigate('restaurant', { storeId: String(s.id) })}
                />
              </View>
            );
          })}
          {products.length > 0 ? (
            <Text style={styles.section} accessibilityRole="header">{mode === 'food' ? t('search.dishes') : t('search.products')}</Text>
          ) : null}
        </View>
      ) : null}
      {hasUnknownDeliveryEligibility ? (
        <TouchableOpacity
          onPress={retryOutletAvailability}
          testID="search-retry-delivery-check"
          accessibilityRole="button"
          accessibilityLabel={t('search.retryDeliveryCheck')}
          style={{
            alignSelf: 'flex-start',
            minHeight: MIN_TAP_TARGET,
            marginTop: space.xs,
            paddingHorizontal: space.sm,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.xs,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            borderRadius: 8,
          }}
        >
          <Feather name="refresh-cw" size={14} color={colors.accent}  importantForAccessibility="no" />
          <Text style={[type.label, { color: colors.accent }]}>{t('search.retryDeliveryCheck')}</Text>
        </TouchableOpacity>
      ) : null}
    </>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[styles.root, { paddingBottom: bottomPad }]}>
      <FlatList
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} testID={refreshing ? 'search-refresh-spinner-active' : 'search-refresh-spinner'} />}
        data={products}
        key={`search-${cols}`}
        numColumns={cols}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
        columnWrapperStyle={cols > 1 ? { gap: 8 } : undefined}
        keyExtractor={(p: any) => String(p.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={header}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ paddingVertical: 8 }} color={colors.accent} /> : null}
        ListEmptyComponent={
          showError || loading || refreshing ? null : noResults ? (
            <View>
              {aiSummary ? (
                <Text testID="search-ai-summary" style={[type.caption, styles.status, { color: colors.textSecondary, textAlign: 'center' }]}>
                  {aiSummary}
                </Text>
              ) : null}
              <EmptyStateView kind="search" title={t('search.emptyTitle')} body={t('search.emptyBody')} ctaLabel={t('search.emptyCTA')} onCTA={() => { setCategory(''); clearQuery(); }} />
            </View>
          ) : shownStores.length > 0 || buyAgain.length > 0 ? null : (
            <View style={styles.empty}>
              <Feather name="search" size={32} color={colors.textMuted}  importantForAccessibility="no" />
              <Text style={[type.caption, { color: colors.textMuted, marginBottom: 8 }]}>
                {loading ? t('search.searching') : config.searchPlaceholder}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                {searchTrendingFor(mode).map((term) => (

                  <TouchableOpacity
                    key={term}
                    onPress={() => setQuery(term)}
                    style={[styles.termChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    accessibilityRole="button"
                    accessibilityLabel={t('search.forTerm').replace('{term}', term)}
                  >
                    <Text style={[type.caption, { color: colors.text }]}>{term}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )
        }
        accessibilityRole="list"
        accessibilityLabel={query.trim() ? t('search.resultList').replace('{count}', String(products.length)) : t('search.title')}
        renderItem={({ item }: { item: any }) => (
          <View testID="search-result-product" style={{ width: tileW, marginBottom: 8 }}>
            <ProductTile
              width={tileW}
              product={item}
              cartQty={cartItems[String(item.id)] ?? 0}
              isFavorite={favorites.has(String(item.id))}
              orderable={searchOutletAvailabilityFor(deliveryByStore, String(item.storeId ?? ''), hasDeliveryPin) === 'available'}
              orderabilityLabel={deliveryLabelFor(searchOutletAvailabilityFor(deliveryByStore, String(item.storeId ?? ''), hasDeliveryPin))}
              onAdd={() => {
                logEvent('cart.quick_add', { productId: String(item.id), source: 'search', mode });
                void handleAddToCart(String(item.id), undefined, String(item.storeId ?? ''));
              }}
              onDec={() => {
                const qty = cartItems[String(item.id)] ?? 0;
                void handleAdjustQty(String(item.id), -1);
              }}
              onInc={() => void handleAdjustQty(String(item.id), 1)}
              onToggleFavorite={() => void handleToggleFavorite(String(item.id), String(item.storeId ?? ''))}
              onPress={() =>
                (navigation as any).navigate('productDetail', {
                  productId: String(item.id),
                  product: item,
                  storeId: String(item.storeId ?? ''),
                })
              }
            />
          </View>
        )}
      />
      <FiltersSheet
        visible={filtersOpen}
        filters={filters}
        brands={brands}
        onApply={setFilters}
        onClose={() => setFiltersOpen(false)}
      />
      {dialog}
    </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bg, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { ...type.title, color: colors.text, marginBottom: 12 },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      padding: 8,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 15,
    },
    row: { flexDirection: 'row', alignItems: 'center' },
    status: { marginTop: 8 },
    section: { ...type.section, marginTop: 16, color: colors.text },
    termChip: {
      paddingHorizontal: 12,
      minHeight: MIN_TAP_TARGET,
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: StyleSheet.hairlineWidth,
    },
    catChip: {
      paddingHorizontal: 12,
      minHeight: MIN_TAP_TARGET,
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: StyleSheet.hairlineWidth,
    },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    filterBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    filterBadge: { position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
    filterBadgeText: { color: colors.textOnAccentPrimary, fontSize: 10, fontWeight: '700' },
    voicePanel: {
      marginTop: 8,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      backgroundColor: colors.surface,
      padding: 12,
      gap: 8,
    },
    voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    voiceText: { color: colors.text, fontSize: 14, flexShrink: 1 },
    voiceMuted: { color: colors.textMuted, fontStyle: 'italic' },
    voiceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: MIN_TAP_TARGET,
      paddingHorizontal: 12,
      borderRadius: 18,
      backgroundColor: colors.accent,
      justifyContent: 'center',
    },
    voiceBtnText: { color: colors.textOnAccentPrimary, fontSize: 13, fontWeight: '600' },
    voiceBtnGhost: {
      minHeight: MIN_TAP_TARGET,
      paddingHorizontal: 12,
      borderRadius: 18,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderStrong,
      justifyContent: 'center',
      alignItems: 'center',
    },
    voiceBtnGhostText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  });
}
