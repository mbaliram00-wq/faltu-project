/**
 * Minimal Expo buyer shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/buyer-mobile start
 * Token: paste JWT from `pnpm mint-token` (dev only).
 */
// shims.d.ts ambient-declares react-native without touchables; augment so
// themed pressables typecheck (shells keep loose component typing).
declare module 'react-native' {
  export const TouchableOpacity: import('react').ComponentType<Record<string, unknown>>;
}

import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Button,
  FlatList,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';

// exports resolution (npm requires @scope/name; TS6+TS7 both reject it).
// Relative dist import = repo convention (exports → dist/), works in tsc+metro.
// Fix properly: rename package to @faltu/web-tokens, then revert to package import.
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import {
  createApiClient,
  type Store,
  type StoreProduct,
  type Order,
  type Notification,
  type Cart,
  type CatalogCategoryFacet,
  type CityConfig,
  type OrderTimeline,
  type FavoriteLine,
} from '@faltu/api-client';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function App() {
  const { colors, isDark } = useFaltuTheme();

  const styles = StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bg },
    title: { fontSize: 22, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      minHeight: 64,
      marginTop: 4,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    status: { marginTop: 8, color: colors.accent, minHeight: 20 },
    fillBtn: {
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600', textAlign: 'center' },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    productName: { fontWeight: '600', color: colors.text },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace' },
    actions: { gap: 4, alignItems: 'flex-end' },
  });

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState('');
  const [cities, setCities] = useState<CityConfig[]>([]);
  const [citySlug, setCitySlug] = useState('gurgaon');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState<CatalogCategoryFacet[]>([]);
  const [searchBackend, setSearchBackend] = useState('');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [lastOrder, setLastOrder] = useState<Order | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [timeline, setTimeline] = useState<{ orderId: string; events: OrderTimeline['events'] } | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [lastPlan, setLastPlan] = useState<{ query: string; lines: { productId: string; quantity: number }[] } | null>(null);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [favorites, setFavorites] = useState<FavoriteLine[]>([]);
  const [promoCode, setPromoCode] = useState('');
  const [tipRupees, setTipRupees] = useState('');
  const [planQuery, setPlanQuery] = useState('');
  const [planBudget, setPlanBudget] = useState('50000');
  const [gourmet, setGourmet] = useState<Array<{ id: string; name: string; pricePaisa: number; badge: string }>>([]);
  const [membership, setMembership] = useState<{ tier: string; status: string; expiresAt: string } | null>(null);
  const [coinsPaisa, setCoinsPaisa] = useState(0);
  const [inviteCode, setInviteCode] = useState('');

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
      }),
    [token],
  );

  const loadInbox = useCallback(async () => {
    try {
      setNotifications(await api.listNotifications({ limit: 20 }));
    } catch {
      setNotifications([]);
    }
  }, [api]);

  const loadCart = useCallback(async () => {
    try {
      setCart(await api.getCart());
    } catch {
      setCart(null);
    }
  }, [api]);

  const loadOrders = useCallback(async () => {
    try {
      const o = await api.listOrders();
      setRecentOrders(o);
      if (o[0]) setLastOrder(o[0] ?? null);
    } catch {
      setRecentOrders([]);
    }
  }, [api]);

  const RETURN_CODES = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'QUALITY', 'OTHER'] as const;

  const cancelOrder = useCallback(async (orderId: string) => {
    Alert.alert('Cancel order?', 'This cannot be undone.', [
      {
        text: 'Cancel order',
        onPress: () => {
          void api
            .cancelOrder(orderId)
            .then((o) => {
              setStatus(
                o.refund?.paymentStatus === 'REFUNDED'
                  ? `Cancelled · refunded ${o.refund.amountPaisa}p`
                  : 'Order cancelled',
              );
              return loadOrders();
            })
            .catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
        },
      },
      { text: 'Keep it', style: 'cancel' as const },
    ]);
  }, [api, loadOrders]);

  const track = useCallback(async (orderId: string) => {
    try {
      const tl = await api.getOrderTimeline(orderId);
      setTimeline({ orderId, events: tl.events });
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }, [api]);

  const requestReturn = useCallback((orderId: string) => {
    Alert.alert(
      'Return request',
      'Pick a reason (evidence upload comes with photo capture later)',
      [
        ...RETURN_CODES.map((code) => ({
          text: code,
          onPress: () => {
            void api
              .createReturnRequest({ orderId, reasonCode: code })
              .then((ret) => {
                setStatus(`Return #${ret.id.slice(0, 8)} · ${ret.status}`);
                return loadOrders();
              })
              .catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
          },
        })),
        { text: 'Cancel', style: 'cancel' as const },
      ],
    );
  }, [api, loadOrders]);

  const reorder = useCallback(
    async (orderId?: string) => {
      setLoading(true);
      try {
        const r = await api.reorderCart(orderId);
        setCart(r.cart);
        if (r.cart.storeId) setStoreId(String(r.cart.storeId));
        setStatus(`Reordered ${r.sourceOrderId.slice(0, 8)}… · ${r.cart.items.length} line(s)`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const loadProducts = useCallback(
    async (sid: string, q: string, cat: string) => {
      const result = await api.searchCatalog(sid, {
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(cat ? { category: cat } : {}),
      });
      setProducts(result.products);
      setCategories(result.categories ?? []);
      setSearchBackend(result.backend ?? '');
      return result;
    },
    [api],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      const [s, cityList] = await Promise.all([
        api.listStores(),
        api.listCities().catch(() => [] as CityConfig[]),
      ]);
      setStores(s);
      setCities(cityList);
      const city =
        cityList.find((c) => c.slug === citySlug) ?? cityList[0] ?? null;
      if (city) setCitySlug(city.slug);
      const sid =
        (city?.defaultStoreId as string | undefined) ||
        storeId ||
        (s[0] ? String(s[0].id) : '');
      setStoreId(sid);
      let backend = '';
      if (sid) {
        const r = await loadProducts(sid, query, category);
        backend = r.backend ?? '';
      }
      await Promise.all([loadInbox(), loadCart(), loadOrders()]);
      try {
        const f = await api.listFavorites(storeId ? { storeId } : undefined);
        setFavorites(f.items);
      } catch {
        setFavorites([]);
      }
      const fee = city ? ` · fee ${city.deliveryFeePaisa}p` : '';
      setStatus(
        `role=${me.role} · ${backend || 'catalog'}${category ? ` · ${category}` : ''}${fee}`,
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, storeId, citySlug, query, category, loadProducts, loadInbox, loadCart, loadOrders]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const RATEABLE = new Set(['DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'SETTLEMENT_PENDING', 'SETTLED']);

  const rateOrder = useCallback(
    async (orderId: string) => {
      Alert.alert(`Rate order ${String(orderId).slice(0, 8)}…`, 'Stars', [
        ...[1, 2, 3, 4, 5].map((stars) => ({
          text: `${stars}★`,
          onPress: () => {
            void api
              .rateOrder(orderId, { stars })
              .then(() => setStatus(`Rated ${stars}★ ${String(orderId).slice(0, 8)}…`))
              .catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
          },
        })),
        { text: 'Close', style: 'cancel' as const },
      ]);
    },
    [api],
  );

  const aiReorder = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.reorderBest();
      setCart(r.cart);
      if (r.cart.storeId) setStoreId(String(r.cart.storeId));
      setStatus(`AI reorder ${String(r.sourceOrderId).slice(0, 8)} (${r.candidate.status}) · ${r.cart.items.length} line(s)`);
      await loadProducts(String(r.cart.storeId), query, category);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, query, category, loadProducts]);

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const isFav = favorites.some((f) => f.productId === productId);
      try {
        const list = isFav
          ? await api.removeFavorite(productId)
          : await api.addFavorite(storeId, productId);
        setFavorites(list.items);
        setStatus(isFav ? `Unsaved ${productId.slice(0, 8)}` : `Saved ${productId.slice(0, 8)} · ${list.items.length}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      }
    },
    [api, storeId, favorites],
  );

  const buy = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      setLoading(true);
      try {
        const order = await api.createOrder(
          {
            storeId,
            items: [{ productId, quantity: 1 }],
          },
          { idempotencyKey: `order_${storeId}_${productId}:1` },
        );
        const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: `checkout_${order.id}` });
        await api.confirmPayment(payment.id, `confirm_${order.id}`);
        const full = await api.getOrder(order.id);
        setLastOrder(full);
        await Promise.all([loadInbox(), loadCart(), loadOrders()]);
        setStatus(`Ordered ${full.id.slice(0, 8)}… · ${full.status}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId, loadInbox, loadCart, loadOrders],
  );

  const addToCart = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      setLoading(true);
      try {
        setCart(await api.addCartItem(storeId, productId, 1));
        setStatus(`Cart · +1 · ${productId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId],
  );

  const setQty = useCallback(
    async (productId: string, next: number) => {
      setLoading(true);
      try {
        const c = await api.setCartItemQuantity(productId, Math.min(Math.max(next, 0), 99));
        setCart(c);
        setStatus(next === 0 ? 'Removed from cart' : `Qty ${productId.slice(0, 8)} → ${next}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const removeFromCart = useCallback(
    async (productId: string) => {
      setLoading(true);
      try {
        setCart(await api.removeCartItem(productId));
        setStatus('Removed from cart');
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const clearCart = useCallback(async () => {
    setLoading(true);
    try {
      setCart(await api.clearCart());
      setStatus('Cart cleared');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const checkoutCart = useCallback(async () => {
    setLoading(true);
    try {
      const tip = Math.min(Math.max(Math.round(Number(tipRupees) * 100) || 0, 0), 50_000);
      const { order, pricing } = await api.checkoutCart({
        citySlug,
        ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
        ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
        ...(tip > 0 ? { tipPaisa: tip } : {}),
      });
      const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: `checkout_${order.id}` });
      await api.confirmPayment(payment.id, `confirm_${order.id}`);
      const full = await api.getOrder(order.id);
      setLastOrder(full);
      await Promise.all([loadInbox(), loadCart(), loadOrders()]);
      setStatus(
        `Cart paid · ${full.id.slice(0, 8)}… · ${full.status}` +
          (pricing
            ? pricing.freeDeliveryApplied
              ? ` · free delivery (sub ${pricing.subtotalPaisa}p)`
              : ` · delivery ${pricing.appliedDeliveryFeePaisa}p + sub ${pricing.subtotalPaisa}p`
            : ''),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, citySlug, loadInbox, loadCart, loadOrders]);

  const markRead = useCallback(
    async (id: string) => {
      setLoading(true);
      try {
        await api.markNotificationRead(id);
        await loadInbox();
        setStatus(`Read ${id.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, loadInbox],
  );

  const cartLines = cart?.items ?? [];

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Text style={styles.title}>Faltu Buyer</Text>
      <Text style={styles.muted}>Stage 1 Expo · {API_BASE}</Text>

      <Text style={styles.label}>JWT (pnpm mint-token)</Text>
      <TextInput
        style={styles.input}
        multiline
        value={token}
        onChangeText={setToken}
        placeholder="eyJ…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <Text style={styles.label}>Search products</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={query}
        onChangeText={setQuery}
        placeholder="name…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={styles.row}>
        <Button title="Load / search" onPress={() => void load()} />
        <Button title="Refresh" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void load()} />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <Text style={styles.status}>{status}</Text>

      <Text style={styles.section}>Smart (AI plan + loyalty)</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={planQuery}
        onChangeText={setPlanQuery}
        placeholder="e.g. milk, eggs, paneer for the week"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={styles.row}>
        <TextInput
          style={[styles.input, { minHeight: 40, flex: 1 }]}
          value={planBudget}
          onChangeText={setPlanBudget}
          placeholder="budget paisa"
          keyboardType="numeric"
          placeholderTextColor={colors.textMuted}
        />
        <Button
          title="AI plan"
          onPress={() => {
            const budget = Number(planBudget || 0);
            if (!planQuery.trim() || budget <= 0) {
              setStatus('Enter a query and budget');
              return;
            }
            void api
              .assistantPlan(
                planQuery,
                budget,
                undefined,
                lastPlan ? { query: lastPlan.query, lines: lastPlan.lines } : undefined,
              )
              .then(async (plan) => {
                if (plan.lines.length > 0 && storeId) {
                  await api.replaceCart(storeId, plan.lines);
                }
                setLastPlan({ query: planQuery, lines: plan.lines });
                await loadCart();
                setStatus(
                  plan.lines.length > 0
                    ? `AI plan: ${plan.lines.length} lines · ₹${(plan.totalPaisa / 100).toFixed(2)} (replaced cart)${plan.abortedStage ? ` (${plan.abortedStage} timed out)` : ''}`
                    : 'AI plan empty',
                );
              })
              .catch((e) => setStatus(String(e)));
          }}
        />
        <Button
          title="Gourmet"
          color={isDark ? colors.borderStrong : colors.textMuted}
          onPress={() => {
            void api
              .gourmetSection()
              .then((g) => {
                setGourmet(g);
                setStatus(`Gourmet: ${g.length} items`);
              })
              .catch((e) => setStatus(String(e)));
          }}
        />
      </View>
      {gourmet.length
        ? gourmet.slice(0, 5).map((g) => (
            <Text key={g.id} style={styles.muted}>
              {g.badge} · {g.name} · ₹{(g.pricePaisa / 100).toFixed(2)}
            </Text>
          ))
        : null}
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          onPress={() => {
            void api
              .getMembership()
              .then(async (m) => {
                setMembership(m);
                const c = await api.getCoins();
                setCoinsPaisa(c.balancePaisa);
                setStatus(m ? `Pro ${m.status} till ${new Date(m.expiresAt).toLocaleDateString()} · coins ₹${(c.balancePaisa / 100).toFixed(2)}` : 'No membership');
              })
              .catch((e) => setStatus(String(e)));
          }}
        >
          <Text style={styles.fillBtnText}>My Pro</Text>
        </TouchableOpacity>
        <TextInput
          style={[styles.input, { minHeight: 40, flex: 1 }]}
          value={inviteCode}
          onChangeText={setInviteCode}
          placeholder="INVITE-CODE"
          autoCapitalize="characters"
          placeholderTextColor={colors.textMuted}
        />
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          onPress={() => {
            if (!inviteCode.trim()) {
              setStatus('Enter an invite code');
              return;
            }
            void api
              .claimInvite(inviteCode.trim())
              .then(async () => {
                const c = await api.getCoins();
                setCoinsPaisa(c.balancePaisa);
                setStatus('Pro claimed!');
              })
              .catch((e) => setStatus(`Claim failed: ${String(e)}`));
          }}
        >
          <Text style={styles.fillBtnText}>Claim</Text>
        </TouchableOpacity>
      </View>
      {membership ? (
        <Text style={styles.muted}>
          Pro {membership.status} till {new Date(membership.expiresAt).toLocaleDateString()} · coins ₹
          {(coinsPaisa / 100).toFixed(2)}
        </Text>
      ) : null}

      {cities.length ? (
        <>
          <Text style={styles.section}>City ({citySlug})</Text>
          <View style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
            {cities.map((c) => (
              <Button
                key={c.slug}
                title={`${c.name} · ${c.deliveryFeePaisa}p`}
                color={citySlug === c.slug ? undefined : colors.textMuted}
                onPress={() => {
                  setCitySlug(c.slug);
                  const sid = c.defaultStoreId ? String(c.defaultStoreId) : storeId;
                  setStoreId(sid);
                  setStatus(
                    `${c.name}: fee ${c.deliveryFeePaisa}p · SLA ${c.slaMinutes}m · free above ${c.freeDeliveryAbovePaisa}`,
                  );
                  void loadProducts(sid, query, category).then((r) =>
                    setStatus(
                      `${c.name}: fee ${c.deliveryFeePaisa}p · SLA ${c.slaMinutes}m · free above ${c.freeDeliveryAbovePaisa}${r.backend ? ` · ${r.backend}` : ''}`,
                    ),
                  );
                }}
              />
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section}>
        Products {storeId ? `(store ${storeId.slice(0, 8)}…)` : ''}
        {searchBackend ? ` · ${searchBackend}` : ''}
      </Text>
      {categories.length ? (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginBottom: 8 }]}>
          <Button
            title="All"
            color={category ? colors.textMuted : undefined}
            onPress={() => {
              setCategory('');
              if (storeId) {
                void (async () => {
                  setLoading(true);
                  try {
                    await loadProducts(storeId, query, '');
                    setStatus('All categories');
                  } catch (e) {
                    setStatus(e instanceof Error ? e.message : String(e));
                  } finally {
                    setLoading(false);
                  }
                })();
              }
            }}
          />
          {categories.map((c: CatalogCategoryFacet) => (
            <Button
              key={c.value}
              title={`${c.value} (${c.count})`}
              color={category === c.value ? undefined : colors.textMuted}
              onPress={() => {
                setCategory(c.value);
                if (storeId) {
                  void (async () => {
                    setLoading(true);
                    try {
                      await loadProducts(storeId, query, c.value);
                      setStatus(`Category ${c.value}`);
                    } catch (e) {
                      setStatus(e instanceof Error ? e.message : String(e));
                    } finally {
                      setLoading(false);
                    }
                  })();
                }
              }}
            />
          ))}
        </View>
      ) : null}
      <FlatList
        style={{ maxHeight: 180 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        ListEmptyComponent={<Text style={styles.muted}>Load token to fetch catalog</Text>}
        renderItem={({ item }: { item: StoreProduct }) => (
          <View style={styles.card}>
            {item.imageUrl ? (
              <Image
                source={{ uri: API_BASE + item.imageUrl }}
                style={{ width: 48, height: 36, borderRadius: 4, marginRight: 8 }}
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>{item.name}</Text>
              <Text style={styles.muted}>
                {item.pricePaisa} paisa
                {item.category ? ` · ${item.category}` : ''}
              </Text>
            </View>
            <View style={styles.actions}>
              <Button
                title={favorites.some((f) => f.productId === item.id) ? '♥ Saved' : '♡ Save'}
                color={favorites.some((f) => f.productId === item.id) ? undefined : colors.textMuted}
                onPress={() => void toggleFavorite(String(item.id))}
              />
              <Button title="+ Cart" onPress={() => void addToCart(String(item.id))} />
              <Button title="Buy 1" onPress={() => void buy(String(item.id))} />
              {recentOrders.some((o) => String(o.status) === 'PAYMENT_CONFIRMED') ? (
                <Button
                  title="To order"
                  color={isDark ? colors.borderStrong : colors.textMuted}
                  onPress={() => {
                    const open = recentOrders.find(
                      (o) => String(o.status) === 'PAYMENT_CONFIRMED',
                    );
                    if (!open) return;
                    void (async () => {
                      setLoading(true);
                      try {
                        const o = await api.addOrderItems(String(open.id), [
                          { productId: String(item.id), quantity: 1 },
                        ]);
                        setLastOrder(o);
                        await loadOrders();
                        const sec = Math.ceil((o.addItemsWindowMsRemaining ?? 0) / 1000);
                        setStatus(
                          `Added +${o.addedPaisa ?? '?'}p · total ${o.totalPaisa}p` +
                            (o.paymentAmountPaisa != null
                              ? ` · pay ${o.paymentAmountPaisa}p`
                              : '') +
                            ` · ${sec}s left`,
                        );
                      } catch (e) {
                        setStatus(e instanceof Error ? e.message : String(e));
                      } finally {
                        setLoading(false);
                      }
                    })();
                  }}
                />
              ) : null}
            </View>
          </View>
        )}
      />

      <Text style={styles.section}>Cart ({cartLines.length})</Text>
      <TextInput
        style={styles.input}
        placeholder="Delivery note (optional)"
        value={deliveryNote}
        onChangeText={setDeliveryNote}
        placeholderTextColor={colors.textMuted}
      />
      <View style={styles.row}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Promo code"
          value={promoCode}
          onChangeText={setPromoCode}
          placeholderTextColor={colors.textMuted}
        />
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Tip ₹"
          keyboardType="numeric"
          value={tipRupees}
          onChangeText={setTipRupees}
          placeholderTextColor={colors.textMuted}
        />
      </View>
      <View style={styles.row}>
        <Button title="Checkout & pay" disabled={loading} onPress={() => void checkoutCart()} />
        <Button title="Order again" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void reorder()} />
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          onPress={() => void aiReorder()}
        >
          <Text style={styles.fillBtnText}>AI Reorder</Text>
        </TouchableOpacity>
        <Button title="Clear" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void clearCart()} />
      </View>
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        style={{ maxHeight: 120 }}
        data={cartLines}
        keyExtractor={(i: { productId: string; quantity: number }) => String(i.productId)}
        ListEmptyComponent={<Text style={styles.muted}>Empty — use + Cart</Text>}
        renderItem={({ item }: { item: { productId: string; quantity: number } }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mono}>{String(item.productId).slice(0, 8)}…</Text>
              <Text style={styles.muted}>× {item.quantity}</Text>
            </View>
            <View style={styles.row}>
              <Button title="−" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void setQty(String(item.productId), item.quantity - 1)} />
              <Button title="+" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void setQty(String(item.productId), item.quantity + 1)} />
              <TouchableOpacity
                style={[styles.fillBtn, { backgroundColor: colors.danger }]}
                onPress={() => void removeFromCart(String(item.productId))}
              >
                <Text style={styles.fillBtnText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {timeline ? (
        <View style={styles.card}>
          <Text style={styles.section}>Timeline {String(timeline.orderId).slice(0, 8)}…</Text>
          {timeline.events.map((ev) => (
            <Text key={`${ev.toStatus}-${ev.createdAt}`} style={styles.mono}>
              {ev.toStatus} · {new Date(ev.createdAt).toLocaleString()}
              {ev.note ? ` · ${ev.note}` : ''}
            </Text>
          ))}
          <Button
            title="Close"
            color={isDark ? colors.borderStrong : colors.textMuted}
            onPress={() => setTimeline(null)}
          />
        </View>
      ) : null}
      <Text style={styles.section}>Orders ({recentOrders.length})</Text>
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        style={{ maxHeight: 160 }}
        data={recentOrders.slice(0, 20)}
        keyExtractor={(o: Order) => String(o.id)}
        ListEmptyComponent={<Text style={styles.muted}>No orders yet</Text>}
        renderItem={({ item }: { item: Order }) => {
          const n = item.items?.length ?? 0;
          const subbed = (item.items ?? []).filter((i) => i.substituteOfProductId).length;
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  {String(item.status)} · {item.totalPaisa ?? '—'}p · {n} line(s)
                  {subbed > 0 ? ` · ${subbed} substituted` : ''}
                  {String(item.status) === 'DELIVERED' &&
                  typeof item.returnWindowMsRemaining === 'number'
                    ? ` · return window ${fmtWindow(item.returnWindowMsRemaining)}`
                    : ''}
                  {item.deliveryNote ? ` · note “${String(item.deliveryNote).slice(0, 40)}”` : ''}
                </Text>
              </View>
              {n > 0 ? (
                <Button title="Again" onPress={() => void reorder(String(item.id))} />
              ) : null}
              <Button title="Track" color={isDark ? colors.borderStrong : colors.textMuted} onPress={() => void track(String(item.id))} />
              {['CREATED','PENDING_PAYMENT','PAYMENT_CONFIRMED','STORE_ACCEPTED','PICKING','PACKED'].includes(String(item.status)) ? (
                <TouchableOpacity
                  style={[styles.fillBtn, { backgroundColor: colors.danger }]}
                  onPress={() => void cancelOrder(String(item.id))}
                >
                  <Text style={styles.fillBtnText}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
              {RATEABLE.has(String(item.status)) ? (
                <TouchableOpacity
                  style={[styles.fillBtn, { backgroundColor: colors.accent }]}
                  onPress={() => void rateOrder(String(item.id))}
                >
                  <Text style={styles.fillBtnText}>Rate</Text>
                </TouchableOpacity>
              ) : null}
              {String(item.status) === 'DELIVERED' && (item.returnWindowMsRemaining ?? 0) > 0 ? (
                <Button
                  title="Return"
                  color={colors.statusWarning}
                  onPress={() => requestReturn(String(item.id))}
                />
              ) : null}
            </View>
          );
        }}
      />

      <Text style={styles.section}>
        Inbox ({notifications.filter((n) => !n.read).length} unread)
      </Text>
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={notifications}
        keyExtractor={(n: Notification) => String(n.id)}
        ListEmptyComponent={
          <Text style={styles.muted}>No notifications (order status changes appear here)</Text>
        }
        renderItem={({ item }: { item: Notification }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>
                {item.title}
                {item.read ? '' : ' · new'}
              </Text>
              <Text style={styles.muted}>{item.body}</Text>
            </View>
            <View style={styles.row}>
              {!item.read ? (
                <Button title="Read" onPress={() => void markRead(String(item.id))} />
              ) : null}
              {typeof item.data?.orderId === 'string' ? (
                <TouchableOpacity
                  style={[styles.fillBtn, { backgroundColor: colors.accent }]}
                  onPress={() => void track(String(item.data.orderId))}
                >
                  <Text style={styles.fillBtnText}>Track</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}
      />

      {stores.length ? (
        <>
          <Text style={styles.section}>Stores</Text>
          <View style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
            {stores.map((st) => (
              <Button
                key={String(st.id)}
                title={`${String(st.id).slice(0, 8)}${st.rating?.count ? ` · ${st.rating.average}★` : ''}`}
                color={storeId === String(st.id) ? undefined : colors.textMuted}
                onPress={() => {
                  setStoreId(String(st.id));
                  void loadProducts(String(st.id), query, category).then((r) =>
                    setStatus(`Store ${String(st.id).slice(0, 8)}…${r.backend ? ` · ${r.backend}` : ''}`),
                  );
                }}
              />
            ))}
          </View>
        </>
      ) : null}
    </SafeAreaView>
  );
}
