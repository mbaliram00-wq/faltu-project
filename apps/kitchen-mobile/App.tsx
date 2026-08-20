/**
 * Minimal Expo kitchen shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/kitchen-mobile start
 * Token: paste JWT from `pnpm mint-token kitchen` (dev only).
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
import { createApiClient, type Order } from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

function nextAction(status: string): { label: string; to: string } | null {
  if (status === 'PAYMENT_CONFIRMED') return { label: 'Accept', to: 'STORE_ACCEPTED' };
  if (status === 'STORE_ACCEPTED') return { label: 'Start prep', to: 'PICKING' };
  if (status === 'PICKING') return { label: 'Ready / packed', to: 'PACKED' };
  return null;
}

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [focusOpen, setFocusOpen] = useState(true);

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
      setStatus(`role=${me.role} store=${String(me.storeId ?? '—').slice(0, 8)}…`);
      let list = await api.listOrders();
      if (focusOpen) {
        list = list.filter((o) =>
          ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(o.status)),
        );
      }
      setOrders(list);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, focusOpen]);

  const advance = useCallback(
    async (orderId: string, to: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, to);
        setStatus(`${to} · ${orderId.slice(0, 8)}…`);
        // reload with same filter
        let list = await api.listOrders();
        if (focusOpen) {
          list = list.filter((o) =>
            ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(o.status)),
          );
        }
        setOrders(list);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, focusOpen],
  );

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
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    orderId: { fontWeight: '600', color: colors.text, fontFamily: 'monospace' },
    badge: { color: colors.statusSuccess, fontWeight: '600', fontSize: 12 },
  });

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Text style={styles.title}>Faltu Kitchen</Text>
      <Text style={styles.muted}>Stage 1 Expo · prep · {API_BASE}</Text>

      <Text style={styles.label}>JWT (pnpm mint-token kitchen)</Text>
      <TextInput
        style={styles.input}
        multiline
        value={token}
        onChangeText={setToken}
        placeholder="eyJ…"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
      />
      <View style={styles.row}>
        <Button title="Load board" onPress={() => void load()} />
        <Button
          title={focusOpen ? 'Show all' : 'Focus open'}
          onPress={() => {
            setFocusOpen((v) => !v);
            // next Load uses flipped filter; trigger immediate reload when token present
            void (async () => {
              if (!token) return;
              setLoading(true);
              try {
                const next = !focusOpen;
                let list = await api.listOrders();
                if (next) {
                  list = list.filter((o) =>
                    ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(
                      String(o.status),
                    ),
                  );
                }
                setOrders(list);
              } catch (e) {
                setStatus(e instanceof Error ? e.message : String(e));
              } finally {
                setLoading(false);
              }
            })();
          }}
        />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <Text style={styles.status}>{status}</Text>

      <Text style={styles.section}>
        Board ({orders.length}){focusOpen ? ' · open only' : ''}
      </Text>
      <FlatList
        data={orders}
        keyExtractor={(o: Order) => String(o.id)}
        ListEmptyComponent={
          <Text style={styles.muted}>Load kitchen token to see prep board</Text>
        }
        renderItem={({ item }: { item: Order }) => {
          const st = String(item.status);
          const action = nextAction(st);
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderId}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  {st} · {item.totalPaisa ?? '—'}p
                </Text>
              </View>
              {action ? (
                <Button
                  title={action.label}
                  onPress={() => void advance(String(item.id), action.to)}
                />
              ) : st === 'PACKED' ? (
                <Text style={styles.badge}>ready</Text>
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}
