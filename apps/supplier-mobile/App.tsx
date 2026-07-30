/**
 * Minimal Expo supplier shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/supplier-mobile start
 * Token: paste JWT from `pnpm mint-token supplier` (dev only).
 */
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  createApiClient,
  type InventoryLevel,
  type StoreProduct,
} from '@faltu/api-client';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

export default function App() {
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [storeName, setStoreName] = useState('');
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
      }),
    [token],
  );

  const load = useCallback(async () => {
    setLoading(true);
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
      setStatus(`role=${me.role} store=${sid.slice(0, 8)}…`);
      const q = query.trim();
      const [p, inv] = await Promise.all([
        api.listStoreProducts(sid, q ? { q } : undefined),
        api.listStoreInventory(sid),
      ]);
      setProducts(p);
      setInventory(inv);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, query]);

  const restock = useCallback(
    async (productId: string, qty: number) => {
      setLoading(true);
      try {
        await api.restockInventory(storeId, productId, qty);
        setInventory(await api.listStoreInventory(storeId));
        setStatus(`Restocked +${qty} · ${productId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId],
  );

  const invFor = (productId: string) =>
    inventory.find((i) => String(i.productId) === String(productId));

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <Text style={styles.title}>WerOne Supplier</Text>
      <Text style={styles.muted}>
        Stage 1 Expo · restock · {API_BASE}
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
      />
      <Text style={styles.label}>Search products</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={query}
        onChangeText={setQuery}
        placeholder="name contains…"
        autoCapitalize="none"
      />
      <View style={styles.row}>
        <Button title="Load / search" onPress={() => void load()} />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <Text style={styles.status}>{status}</Text>

      <Text style={styles.section}>Catalog / stock ({products.length})</Text>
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
                  {item.pricePaisa}p · avail {inv?.available ?? 0} · rsvd {inv?.reserved ?? 0}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  muted: { color: '#64748b', marginTop: 4, fontSize: 13 },
  label: { marginTop: 12, fontWeight: '600', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 8,
    minHeight: 64,
    marginTop: 4,
    backgroundColor: '#fff',
    fontSize: 12,
  },
  row: { marginTop: 8, alignItems: 'flex-start' },
  status: { marginTop: 8, color: '#0f766e', minHeight: 20 },
  section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: '#0f172a' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  productName: { fontWeight: '600', color: '#0f172a' },
  actions: { gap: 4, alignItems: 'flex-end' },
});
