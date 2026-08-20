/**
 * Expo supplier app — Stock / Orders / Pricing / Settlements (Roadmap Phase 3).
 * Stage 1 API via @faltu/api-client. Run: pnpm --filter @faltu/supplier-mobile start
 * Token: paste JWT from `pnpm mint-token supplier` (dev only).
 */
// shims.d.ts ambient-declares react-native without touchables; augment so
// themed pressables typecheck (shells keep loose component typing).
declare module 'react-native' {
  export const TouchableOpacity: import('react').ComponentType<Record<string, unknown>>;
}

import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  createApiClient,
  type InventoryLevel,
  type StoreProduct,
} from '@faltu/api-client';

// relative import to built dist instead of '@faltu/modules/web-tokens/rn'
import { useFaltuTheme } from '@faltu/web-tokens/rn';

interface SupplyOrder {
  id: string;
  supplierId: string;
  storeId: string;
  status: 'CREATED' | 'ACCEPTED' | 'REJECTED' | 'FULFILLED' | string;
  grossPaisa: number;
  commissionPaisa: number;
  netPaisa: number;
  createdAt: string;
}

interface SettlementStatement {
  id: string;
  cycleStart: string;
  cycleEnd: string;
  grossPaisa: number;
  commissionPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: string;
}

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

type Tab = 'stock' | 'orders' | 'pricing' | 'settlements';

const TABS: { key: Tab; label: string }[] = [
  { key: 'stock', label: 'Stock' },
  { key: 'orders', label: 'Orders' },
  { key: 'pricing', label: 'Pricing' },
  { key: 'settlements', label: 'Settlements' },
];

const paisa = (p: number) => `₹${(p / 100).toFixed(2)}`;

function useApi(getToken: () => string | null) {
  return useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken,
      }),
    [getToken],
  );
}

function useStoreScope(
  api: ReturnType<typeof createApiClient>,
  token: string,
): [string, string] {
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [storeName, setStoreName] = useState('');
  useMemo(() => {
    if (!token) return;
    void (async () => {
      try {
        const me = await api.me();
        const sid = (me.storeId as string | undefined) || DEMO_STORE;
        setStoreId(sid);
        try {
          const store = await api.getStore(sid);
          setStoreName(store.name ?? '');
        } catch {
          setStoreName('');
        }
      } catch {
        // token not yet valid — screens surface their own errors
      }
    })();
  }, [api, token]);
  return [storeId, storeName];
}

function StockTab({
  api,
  storeId,
  status,
  setStatus,
  styles,
}: {
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  status: string;
  setStatus: (s: string) => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const { colors } = useFaltuTheme({ dark: true });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = query.trim();
      const [p, inv] = await Promise.all([
        api.listStoreProducts(storeId, q ? { q } : undefined),
        api.listStoreInventory(storeId),
      ]);
      setProducts(p);
      setInventory(inv);
      setStatus(`catalog ${p.length} · stock rows ${inv.length}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, storeId, query, setStatus]);

  const restock = useCallback(
    async (productId: string, qty: number) => {
      setLoading(true);
      try {
        await api.restockInventory(storeId, productId, qty);
        setInventory(await api.listStoreInventory(storeId));
        setStatus(`Restocked +${qty}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId, setStatus],
  );

  const invFor = (productId: string) =>
    inventory.find((i) => String(i.productId) === String(productId));

  return (
    <>
      <Text style={styles.label}>Search products</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={query}
        onChangeText={setQuery}
        placeholder="name contains…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={styles.row}>
        <Button title="Load / search" onPress={() => void load()} disabled={loading} />
      </View>
      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        ListEmptyComponent={<Text style={styles.muted}>Load supplier token</Text>}
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.productName}>{item.name}</Text>
                <Text style={styles.muted}>
                  {paisa(item.pricePaisa)} · avail {inv?.available ?? 0} · rsvd {inv?.reserved ?? 0}
                </Text>
              </View>
              <View style={styles.actions}>
                <Button title="+10" onPress={() => void restock(String(item.id), 10)} />
                <Button title="+50" onPress={() => void restock(String(item.id), 50)} />
              </View>
            </View>
          );
        }}
      />
    </>
  );
}

function OrdersTab({
  api,
  status,
  setStatus,
  styles,
}: {
  api: ReturnType<typeof createApiClient>;
  status: string;
  setStatus: (s: string) => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<SupplyOrder[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSupplyOrders();
      setOrders(list);
      setStatus(`supply orders ${list.length}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, setStatus]);

  const transition = useCallback(
    async (id: string, to: 'ACCEPTED' | 'REJECTED' | 'FULFILLED') => {
      setLoading(true);
      try {
        await api.transitionSupplyOrder(id, to);
        setOrders(await api.listSupplyOrders());
        setStatus(`${id.slice(0, 8)}… → ${to}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, setStatus],
  );

  return (
    <>
      <View style={styles.row}>
        <Button title="Refresh orders" onPress={() => void load()} disabled={loading} />
      </View>
      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={orders}
        keyExtractor={(o: SupplyOrder) => String(o.id)}
        ListEmptyComponent={<Text style={styles.muted}>No supply orders</Text>}
        renderItem={({ item }: { item: SupplyOrder }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>
                {item.status}
              </Text>
              <Text style={styles.muted}>
                gross {paisa(item.grossPaisa)} · net {paisa(item.netPaisa)}
              </Text>
              <Text style={styles.muted}>{new Date(item.createdAt).toLocaleString()}</Text>
            </View>
            <View style={styles.actions}>
              {item.status === 'CREATED' ? (
                <>
                  <Button title="Accept" onPress={() => void transition(item.id, 'ACCEPTED')} />
                  <Button title="Reject" onPress={() => void transition(item.id, 'REJECTED')} />
                </>
              ) : null}
              {item.status === 'ACCEPTED' ? (
                <Button title="Fulfill" onPress={() => void transition(item.id, 'FULFILLED')} />
              ) : null}
            </View>
          </View>
        )}
      />
    </>
  );
}

function PricingTab({ api, storeId, styles }: {
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, inv] = await Promise.all([
        api.listStoreProducts(storeId),
        api.listStoreInventory(storeId),
      ]);
      setProducts(p);
      setInventory(inv);
    } finally {
      setLoading(false);
    }
  }, [api, storeId]);

  const invFor = (productId: string) =>
    inventory.find((i) => String(i.productId) === String(productId));

  useMemo(() => {
    if (storeId) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  return (
    <>
      <View style={styles.row}>
        <Button title="Refresh pricing" onPress={() => void load()} disabled={loading} />
      </View>
      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.productName}>{item.name}</Text>
                <Text style={styles.muted}>
                  unit {paisa(item.pricePaisa)} · avail {inv?.available ?? 0} · rsvd {inv?.reserved ?? 0}
                </Text>
                {item.category ? <Text style={styles.muted}>cat · {item.category}</Text> : null}
              </View>
            </View>
          );
        }}
      />
    </>
  );
}

function SettlementsTab({
  api,
  status,
  setStatus,
  styles,
}: {
  api: ReturnType<typeof createApiClient>;
  status: string;
  setStatus: (s: string) => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const [loading, setLoading] = useState(false);
  const [statements, setStatements] = useState<SettlementStatement[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSupplierStatements();
      setStatements(list);
      setStatus(`statements ${list.length}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, setStatus]);

  return (
    <>
      <View style={styles.row}>
        <Button title="Refresh settlements" onPress={() => void load()} disabled={loading} />
      </View>
      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={statements}
        keyExtractor={(s: SettlementStatement) => String(s.id)}
        ListEmptyComponent={<Text style={styles.muted}>No statements yet</Text>}
        renderItem={({ item }: { item: SettlementStatement }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>
                {item.status} · {item.cycleStart.slice(0, 10)} → {item.cycleEnd.slice(0, 10)}
              </Text>
              <Text style={styles.muted}>
                gross {paisa(item.grossPaisa)} · comm {paisa(item.commissionPaisa)} · ded{' '}
                {paisa(item.deductionsPaisa)}
              </Text>
              <Text style={styles.muted}>net {paisa(item.netPaisa)}</Text>
            </View>
          </View>
        )}
      />
    </>
  );
}

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('stock');
  const [status, setStatus] = useState('');

  const api = useApi(useCallback(() => token || null, [token]));
  const [storeId, storeName] = useStoreScope(api, token);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Text style={styles.title}>Faltu Supplier</Text>
      <Text style={styles.muted}>
        Stage 1 Expo · {API_BASE}
        {storeName ? ` · ${storeName}` : ''}
      </Text>

      <Text style={styles.label}>JWT (pnpm mint-token supplier)</Text>
      <TextInput
        style={styles.input}
        multiline
        value={token}
        onChangeText={setToken}
        placeholder="eyJ…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <Text style={styles.status}>{status}</Text>

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <View key={t.key} style={styles.tabWrap}>
            <TouchableOpacity
              style={[styles.tabBtn, { backgroundColor: tab === t.key ? colors.accent : colors.textMuted }]}
              onPress={() => setTab(t.key)}
            >
              <Text style={styles.tabBtnText}>{t.label}</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>

      {tab === 'stock' ? (
        <StockTab api={api} storeId={storeId} status={status} setStatus={setStatus} styles={styles} />
      ) : null}
      {tab === 'orders' ? (
        <OrdersTab api={api} status={status} setStatus={setStatus} styles={styles} />
      ) : null}
      {tab === 'pricing' ? <PricingTab api={api} storeId={storeId} styles={styles} /> : null}
      {tab === 'settlements' ? (
        <SettlementsTab api={api} status={status} setStatus={setStatus} styles={styles} />
      ) : null}
    </SafeAreaView>
  );
}

const makeStyles = (colors: ReturnType<typeof useFaltuTheme>['colors']) =>
  StyleSheet.create({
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
    row: { marginTop: 8, alignItems: 'flex-start' },
    status: { marginTop: 8, color: colors.accent, minHeight: 20 },
    tabs: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
    tabWrap: { flex: 1, minWidth: 90 },
    tabBtn: {
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
      // Android-native Button cannot set text color; dark text on fill (white on
      // the 400 accent ≈1.9:1 fails AA). §7: on-accent text is neutral/950.
    },
    tabBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600' },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    productName: { fontWeight: '600', color: colors.text },
    actions: { gap: 4, alignItems: 'flex-end' },
  });