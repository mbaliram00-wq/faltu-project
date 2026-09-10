/**
 * DeepLinkContext — handles incoming universal links + custom scheme URLs.
 * AD-16: routes: /order/:id → OrdersTab, /product/:id → SearchTab, /cart → CartTab.
 *
 * Auth gate: if user is not authenticated, navigates to home and lets the
 * login flow handle the redirect. Intended destination is NOT queued (prototype stage).
 *
 * Route allowlist: only hostname segments matching known routes are dispatched.
 * PG-26: hostname must match a known route segment; unknown hosts → Home.
 */
import React, { createContext, useContext, useEffect, useRef } from 'react';
import * as Linking from 'expo-linking';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useAuth } from '../hooks/useAuth';

type TabParamList = { Home: undefined; Search: undefined; Cart: undefined; Orders: undefined; Profile: undefined };
type NavProp = BottomTabNavigationProp<TabParamList>;

interface DeepLinkContextValue {
  initialUrl: string | null;
}

const DeepLinkCtx = createContext<DeepLinkContextValue>({ initialUrl: null });

// PG-26: allowlist — only these route segments are dispatched
// P2-08: expanded routes — promo/restaurant/category/search added
const ALLOWED_ROUTES = new Set(['order', 'orders', 'product', 'cart', 'promo', 'restaurant', 'category', 'search']);
// PG-37: hostname allowlist — https:// deep links must match
const ALLOWED_HOSTS = new Set(['faltu.com', 'www.faltu.com']);
// Task 15: validate ID params — must be UUID or slug
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/i;
function isValidId(id: string): boolean {
  return UUID_RE.test(id) || SLUG_RE.test(id);
}

export function DeepLinkProvider({ children }: { children: React.ReactNode }) {
  const nav = useNavigation<NavProp>();
  const { token } = useAuth();
  const initialUrlRef = useRef<string | null>(null);

  useEffect(() => {
    void Linking.getInitialURL().then((url) => {
      if (url) {
        initialUrlRef.current = url;
        handleUrl(url);
      }
    });
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, []);

  function handleUrl(url: string): void {
    const parsed = Linking.parse(url);
    const path = parsed.path ?? '';
    const segments = path.split('/').filter(Boolean);
    const firstSegment = segments[0] ?? '';

    if (!token) {
      nav.navigate('Home');
      return;
    }

    // PG-37: https:// deep links — hostname must be in allowlist
    if (parsed.hostname && !ALLOWED_HOSTS.has(parsed.hostname)) {
      nav.navigate('Home');
      return;
    }

    // PG-26: unknown route segment → fall back to Home
    if (!ALLOWED_ROUTES.has(firstSegment)) {
      nav.navigate('Home');
      return;
    }

    if (firstSegment === 'order' || firstSegment === 'orders') {
      // Task 15: validate order ID if present
      const id = segments[1];
      if (id && !isValidId(id)) { nav.navigate('Home'); return; }
      nav.navigate('Orders');
    } else if (firstSegment === 'product' || firstSegment === 'search' || firstSegment === 'category') {
      const id = segments[1];
      if (id && !isValidId(id)) { nav.navigate('Home'); return; }
      nav.navigate('Search');
    } else if (firstSegment === 'cart' || firstSegment === 'promo' || firstSegment === 'restaurant') {
      nav.navigate('Cart');
    }
  }

  return (
    <DeepLinkCtx.Provider value={{ initialUrl: initialUrlRef.current }}>
      {children}
    </DeepLinkCtx.Provider>
  );
}

export function useDeepLink(): DeepLinkContextValue {
  return useContext(DeepLinkCtx);
}
