/**
 * DeepLinkContext — handles incoming universal links + custom scheme URLs.
 * AD-16: routes: /order/:id → OrdersTab, /product/:id → HomeStack productDetail (PDP), /cart → CartTab,
 * /restaurant/:id → HomeStack restaurant (storeId param), /promo → HomeStack offers.
 *
 * Auth gate: if user is not authenticated, navigates to home and lets the
 * login flow handle the redirect. Intended destination is NOT queued (prototype stage).
 *
 * Route allowlist: only known route segments are dispatched; https hosts must
 * match the whitelist, custom-scheme routes come from the URL authority.
 * PG-26/PG-37 (resolution moved to state/deepLinkRoute.ts, unit tested).
 */
import React, { createContext, useContext, useEffect, useRef } from 'react';
import * as Linking from 'expo-linking';
import { CommonActions, useNavigation, type NavigatorScreenParams } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useAuth } from '../hooks/useAuth';
import { parseDeepLink, isValidId } from './deepLinkRoute';

/** Screens of HomeStack (see nav/stacks.tsx) — deep links land here nested. */
type HomeStackParams = { // eslint-disable-line @typescript-eslint/consistent-type-definitions
  homeMain: undefined;
  restaurant: { storeId: string };
  storeDetail: { storeId: string };
  productDetail: { productId: string };
  categories: { storeId?: string } | undefined;
  addressPicker: undefined;
  offers: undefined;
};
type TabParamList = { // eslint-disable-line @typescript-eslint/consistent-type-definitions
  home: NavigatorScreenParams<HomeStackParams> | undefined;
  search: undefined; cart: undefined; orders: undefined; profile: undefined;
};
type NavProp = BottomTabNavigationProp<TabParamList>;

interface DeepLinkContextValue {
  initialUrl: string | null;
}

const DeepLinkCtx = createContext<DeepLinkContextValue>({ initialUrl: null });

export function DeepLinkProvider({ children }: { children: React.ReactNode }) {
  const nav = useNavigation<NavProp>();
  const { token } = useAuth();
  const initialUrlRef = useRef<string | null>(null);
  // The url listener registers once (useEffect []); a plain `token` closure
  // would freeze at mount value, so every warm link after sign-in/sign-out
  // would fall back to home. Ref keeps the listener on the current session
  // (same pattern as SecureAuthProvider's tokenRef).
  const tokenRef = useRef(token);
  tokenRef.current = token;

  // Fallback landing: Home root.
  // A bare navigate('home') is a no-op when the Home tab is already focused —
  // TabRouter keeps the current route and the Home stack keeps whatever screen
  // it had pushed (restaurant/product/…), so an unknown link left the user
  // stranded there. screen+pop tells the Home stack to drop back to homeMain;
  // v7 forwards params.pop to the child navigator (useNavigationBuilder).
  function goHome(): void {
    nav.dispatch(CommonActions.navigate('home', { screen: 'homeMain', pop: true }));
  }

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
    if (!tokenRef.current) {
      goHome();
      return;
    }

    // PG-26/PG-37: scheme + host + route allowlist live in parseDeepLink
    const target = parseDeepLink(url);
    if (!target) {
      goHome();
      return;
    }
    const { route, param } = target;

    if (route === 'order' || route === 'orders') {
      // Task 15: validate order ID if present
      if (param && !isValidId(param)) { goHome(); return; }
      nav.navigate('orders');
    } else if (route === 'product') {
      // Cold-start PDP: id only — ProductDetailScreen seeds via GET /products/:id
      if (!param || !isValidId(param)) { goHome(); return; }
      nav.navigate('home', { screen: 'productDetail', params: { productId: param } });
    } else if (route === 'search' || route === 'category') {
      if (param && !isValidId(param)) { goHome(); return; }
      nav.navigate('search');
    } else if (route === 'restaurant') {
      if (!param || !isValidId(param)) { goHome(); return; }
      nav.navigate('home', { screen: 'restaurant', params: { storeId: param } });
    } else if (route === 'store') {
      if (!param || !isValidId(param)) { goHome(); return; }
      nav.navigate('home', { screen: 'storeDetail', params: { storeId: param } });
    } else if (route === 'promo') {
      nav.navigate('home', { screen: 'offers' });
    } else if (route === 'cart') {
      nav.navigate('cart');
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
