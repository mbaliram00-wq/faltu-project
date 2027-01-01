/**
 * Static accessibility contract for key touchables.
 *
 * ponytail: no test renderer — @testing-library/react-native 14 needs an
 * uninstalled peer (test-renderer) and react-native's Flow source can't be
 * parsed by vitest. Instead: mock the RN surface, invoke function components
 * directly, and walk the returned React element tree reading a11y props.
 * Runs under `pnpm --filter @faltu/buyer-mobile test` (root include is *.test.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import type { ReactElement, ReactNode } from 'react';

const { fakeTheme } = vi.hoisted(() => {
  // Any token access (colors.foo, radius.sm, space.xs) yields a neutral value.
  const flat = (value: unknown) =>
    new Proxy({}, { get: (_t, key) => (typeof key === 'string' && key === 'shadow' ? '#000000' : value) });
  return {
    fakeTheme: {
      isDark: false,
      colors: flat('#111111'),
      radius: flat(8),
      space: flat(8),
    } as Record<string, unknown>,
  };
});

vi.mock('react-native', () => {
  const host = (name: string) => {
    const C = (_props: { children?: ReactNode }) => null;
    C.displayName = name;
    (C as { __host?: boolean }).__host = true;
    return C;
  };
  return {
    View: host('View'),
    Text: host('Text'),
    TouchableOpacity: host('TouchableOpacity'),
    Pressable: host('Pressable'),
    ScrollView: host('ScrollView'),
    Image: host('Image'),
    ActivityIndicator: host('ActivityIndicator'),
    StyleSheet: { create: <T,>(s: T): T => s, flatten: (s: unknown) => s },
    Platform: { OS: 'android', select: <T,>(o: Record<string, T | undefined>): T | undefined => o.android ?? o.default },
    Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }) },
    PixelRatio: { get: () => 3, roundToNearestPixel: (n: number) => n },
    useColorScheme: () => 'light',
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children?: ReactNode }) => children ?? null,
  SafeAreaView: () => null,
  initialWindowMetrics: null,
}));

// Mocked: real ThemeProvider needs a React dispatcher; real web-tokens/rn
// pulls its own react-native@0.76.9 (Flow source, unparseable by vite).
vi.mock('@faltu/web-tokens/rn', () => ({
  DISABLED_OPACITY: 0.5,
  useFaltuTheme: () => fakeTheme,
  light: fakeTheme,
  dark: fakeTheme,
}));

vi.mock('./theme/ThemeProvider', () => ({
  useTheme: () => fakeTheme,
}));

// EmptyStateView now uses LocaleProvider. Keep this direct-tree contract test
// independent of React context, while resolving copy from the actual English
// dictionary so accessibility assertions catch missing/mismatched translations.
vi.mock('./i18n/LocaleProvider', async () => {
  const { t } = await vi.importActual<typeof import('./i18n/account')>('./i18n/account');
  return { useLocale: () => ({ locale: 'en', t: (key: string) => t('en', key) }) };
});

vi.mock('@expo/vector-icons', () => {
  const Feather = () => null;
  (Feather as { __host?: boolean }).__host = true;
  const MaterialCommunityIcons = () => null;
  (MaterialCommunityIcons as { displayName?: string }).displayName = 'MaterialCommunityIcons';
  (MaterialCommunityIcons as { __host?: boolean }).__host = true;
  return { Feather, MaterialCommunityIcons };
});

vi.mock('expo-haptics', () => ({
  impactAsync: async () => undefined,
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

// Real expo-image drags react-native's entry graph through a path vite cannot
// resolve; the row only needs a placeholder node here.
vi.mock('expo-image', () => {
  const Image = () => null;
  (Image as { __host?: boolean }).__host = true;
  return { Image };
});

import { TabBar } from './nav/TabBar';
import { StickyCartBar } from './components/StickyCartBar';
import { CartStepper } from './components/CartStepper';
import { EmptyStateView } from './components/EmptyStateView';
import { CartItemRow } from './components/CartItemRow';
import { AppButton } from './components/AppButton';

interface Seen {
  name: string;
  testID?: string;
  role?: string;
  label?: string;
  /** Concatenated raw string children (host Text content, when plain strings). */
  text?: string;
  iconName?: string;
  state?: { disabled?: boolean; selected?: boolean };
  hasOnPress: boolean;
}

/** Collect direct plain-string/number children (not nested host subtrees). */
function collectText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  return '';
}

/** Walk an element tree, invoking non-host components, collecting nodes. */
function walk(node: unknown, out: Seen[] = []): Seen[] {
  if (node == null || typeof node === 'string' || typeof node === 'boolean') return out;
  if (typeof node === 'number') return out;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (!('props' in el)) return out;
  const props = (el.props ?? {}) as Record<string, unknown>;
  let type: unknown = el.type;

  // memo/forwardRef: unwrap to the inner render function.
  if (type !== null && typeof type === 'object' && 'type' in (type as object)) {
    type = (type as { type: unknown }).type;
  }
  if (typeof type === 'symbol') {
    walk(props.children, out);
    return out;
  }
  if (typeof type === 'function') {
    if ((type as { __host?: boolean }).__host) {
      out.push({
        name: (type as { displayName?: string }).displayName ?? 'host',
        testID: props.testID as string | undefined,
        role: props.accessibilityRole as string | undefined,
        label: props.accessibilityLabel as string | undefined,
        text: collectText(props.children),
        iconName: props.name as string | undefined,
        state: props.accessibilityState as Seen['state'],
        hasOnPress: typeof props.onPress === 'function',
      });
      walk(props.children, out);
      return out;
    }
    walk((type as (p: object) => unknown)(props), out);
    return out;
  }
  if (typeof type === 'string') {
    walk(props.children, out);
  }
  return out;
}

function render(node: ReactElement): Seen[] {
  return walk(node, []);
}

const interactive = (nodes: Seen[]) => nodes.filter((n) => n.hasOnPress);
const navigationCopy: Record<string, string> = {
  'nav.foodCart': 'Food cart',
  'nav.groceryCart': 'Grocery cart',
  'nav.bothCarts': 'Food and grocery carts',
  'nav.checkoutSeparate': 'Checkouts are separate.',
  'nav.cart': 'Cart',
  'nav.oneItem': '{count} item',
  'nav.itemCount': '{count} items',
};
const navigationTranslate = (key: string): string => navigationCopy[key] ?? key;

describe('every interactive node exposes label + role', () => {
  const cases: [string, ReactElement][] = [
    [
      'TabBar',
      React.createElement(TabBar, {
        tabs: [
          { key: 'home', label: 'Home', icon: 'home' },
          { key: 'search', label: 'Search', icon: 'search' },
          { key: 'cart', label: 'Cart', icon: 'shopping-cart', badge: 3 },
          { key: 'orders', label: 'Orders', icon: 'package' },
          { key: 'profile', label: 'You', icon: 'user' },
        ],
        activeTab: 'home',
        onTabPress: () => undefined,
        navigationLabel: 'Primary navigation',
        translate: navigationTranslate,
        cartKind: 'grocery',
      }),
    ],
    ['StickyCartBar', React.createElement(StickyCartBar, { cartCount: 2, subtotalPaisa: 49900, onPress: () => undefined })],
    ['CartStepper (add)', React.createElement(CartStepper, { cartQty: 0, onAdd: () => undefined, onDec: () => undefined, onInc: () => undefined })],
    ['CartStepper (stepper)', React.createElement(CartStepper, { cartQty: 2, available: 5, onAdd: () => undefined, onDec: () => undefined, onInc: () => undefined })],
    ['EmptyStateView', React.createElement(EmptyStateView, { kind: 'cart', onCTA: () => undefined })],
    ['AppButton', React.createElement(AppButton, { title: 'Place order', onPress: () => undefined })],
  ];

  for (const [name, element] of cases) {
    it(`${name}: no touchable without accessibilityLabel and role`, () => {
      const bad = interactive(render(element)).filter((n) => !n.label || !n.role);
      expect(bad).toEqual([]);
    });
  }
});

describe('TabBar', () => {
  const element = React.createElement(TabBar, {
    tabs: [
      { key: 'home', label: 'Home', icon: 'home' },
      { key: 'cart', label: 'Cart', icon: 'shopping-cart', badge: 3 },
    ],
    activeTab: 'home',
    onTabPress: () => undefined,
    navigationLabel: 'Primary navigation',
    translate: navigationTranslate,
    cartKind: 'grocery',
  });

  it('tabs have role=tab, selected state, stable testIDs', () => {
    const nodes = render(element);
    const home = nodes.find((n) => n.testID === 'tab-home');
    const cart = nodes.find((n) => n.testID === 'tab-cart');
    expect(home?.role).toBe('tab');
    expect(home?.state?.selected).toBe(true);
    expect(home?.label).toBe('Home');
    expect(cart?.role).toBe('tab');
    expect(cart?.state?.selected).toBe(false);
  });

  it('cart tab label carries cart kind + badge count', () => {
    const cart = render(element).find((n) => n.testID === 'tab-cart');
    expect(cart?.label).toBe('Grocery cart, 3 items');
  });

  it('uses a takeaway glyph and localized item count for the Food cart', () => {
    const food = React.createElement(TabBar, {
      tabs: [{ key: 'cart', label: 'Cart', icon: 'shopping-cart', badge: 1 }],
      activeTab: 'cart',
      onTabPress: () => undefined,
      navigationLabel: 'Primary navigation',
      translate: navigationTranslate,
      cartKind: 'food',
    });
    const nodes = render(food);
    expect(nodes.find((n) => n.name === 'MaterialCommunityIcons')?.iconName).toBe('food-takeout-box');
    expect(nodes.find((n) => n.testID === 'tab-cart')?.label).toBe('Food cart, 1 item');
  });

  it('shows a non-colour selected indicator only on the active tab', () => {
    const nodes = render(element);
    expect(nodes.find((n) => n.testID === 'tab-active-indicator-home')?.name).toBe('View');
    expect(nodes.find((n) => n.testID === 'tab-active-indicator-cart')).toBeUndefined();
  });

  it('container exposes a labelled role=tablist', () => {
    const list = render(element).find((n) => n.role === 'tablist');
    expect(list?.label).toBe('Primary navigation');
  });
});

describe('StickyCartBar', () => {
  it('renders nothing when cart is empty', () => {
    const el = React.createElement(StickyCartBar, { cartCount: 0, onPress: () => undefined });
    expect(walk(el, [])).toEqual([]);
  });

  it('bar is a labelled button with count + subtotal', () => {
    const el = React.createElement(StickyCartBar, { cartCount: 1, subtotalPaisa: 9900, onPress: () => undefined });
    const bar = render(el).find((n) => n.testID === 'sticky-cart-bar');
    expect(bar?.role).toBe('button');
    expect(bar?.label).toBe('Cart, 1 item, ₹99');
  });
});

describe('CartStepper', () => {
  const noop = () => undefined;

  it('zero-qty state renders "Add to cart" button', () => {
    const el = React.createElement(CartStepper, { cartQty: 0, onAdd: noop, onDec: noop, onInc: noop });
    const add = render(el).find((n) => n.label === 'Add to cart');
    expect(add?.role).toBe('button');
  });

  it('stepper exposes distinct labels per control and live quantity', () => {
    const el = React.createElement(CartStepper, { cartQty: 2, available: 5, onAdd: noop, onDec: noop, onInc: noop });
    const nodes = render(el);
    expect(nodes.find((n) => n.label === 'Decrease quantity')?.role).toBe('button');
    expect(nodes.find((n) => n.label === 'Increase quantity')?.role).toBe('button');
    expect(nodes.find((n) => n.label === 'Quantity 2')).toBeTruthy();
  });

  it('qty=1 down-control is labelled as remove', () => {
    const el = React.createElement(CartStepper, { cartQty: 1, onAdd: noop, onDec: noop, onInc: noop });
    expect(render(el).find((n) => n.label === 'Remove from cart')?.role).toBe('button');
  });

  it('includes product identity in stepper control labels', () => {
    const el = React.createElement(CartStepper, {
      cartQty: 2,
      available: 5,
      productLabel: 'Amul Taaza Milk, ₹65',
      onAdd: noop,
      onDec: noop,
      onInc: noop,
    });
    const nodes = render(el);
    expect(nodes.find((n) => n.label === 'Amul Taaza Milk, ₹65, Decrease quantity')?.role).toBe('button');
    expect(nodes.find((n) => n.label === 'Amul Taaza Milk, ₹65, Increase quantity')?.role).toBe('button');
  });

  it('disables both stepper controls when the parent is disabled', () => {
    const el = React.createElement(CartStepper, {
      cartQty: 2,
      available: 5,
      disabled: true,
      onAdd: noop,
      onDec: noop,
      onInc: noop,
    });
    const nodes = render(el);
    expect(nodes.find((n) => n.label === 'Decrease quantity')?.state?.disabled).toBe(true);
    expect(nodes.find((n) => n.label === 'Increase quantity')?.state?.disabled).toBe(true);
  });
});

describe('EmptyStateView', () => {
  it.each([
    ['cart', 'Start shopping'],
    ['search', 'Browse categories'],
    ['orders', 'Browse stores'],
  ] as const)('%s CTA is a labelled button (%s)', (kind, cta) => {
    const el = React.createElement(EmptyStateView, { kind, onCTA: () => undefined });
    const button = render(el).find((n) => n.label === cta);
    expect(button?.role).toBe('button');
  });

  it.each([
    ['cart', 'Your cart is empty'],
    ['orders', 'No orders yet'],
  ] as const)('%s title renders as one Text with the full string (%s)', (kind, title) => {
    const el = React.createElement(EmptyStateView, { kind, onCTA: () => undefined });
    expect(render(el).find((n) => n.name === 'Text' && n.text === title)).toBeDefined();
  });

  it('ctaLabel overrides the kind default (service-adaptive CTA)', () => {
    const override = render(
      React.createElement(EmptyStateView, { kind: 'cart', onCTA: () => undefined, ctaLabel: 'Browse Food' }),
    );
    expect(override.find((n) => n.label === 'Browse Food')?.role).toBe('button');
    expect(override.find((n) => n.label === 'Start shopping')).toBeUndefined();
  });

  it('body overrides the kind default (no-location catalog state)', () => {
    const overridden = render(
      React.createElement(EmptyStateView, {
        kind: 'catalog',
        onCTA: () => undefined,
        body: 'Set a delivery location to see what we stock near you.',
      }),
    );
    expect(overridden.find((n) => n.name === 'Text' && n.text === 'Set a delivery location to see what we stock near you.')).toBeDefined();
    expect(overridden.find((n) => n.name === 'Text' && n.text?.includes('Refresh'))).toBeUndefined();
  });

  it('catalog body still renders the kind default when no override is passed', () => {
    const def = render(React.createElement(EmptyStateView, { kind: 'catalog', onCTA: () => undefined }));
    expect(def.find((n) => n.name === 'Text' && n.text === 'No products are available here right now. Refresh, or try another address.')).toBeDefined();
  });
});

describe('AppButton', () => {
  it('label mirrors title and disabled state is exposed', () => {
    const el = React.createElement(AppButton, { title: 'Retry', onPress: () => undefined, disabled: true });
    const btn = render(el).find((n) => n.label === 'Retry');
    expect(btn?.role).toBe('button');
    expect(btn?.state?.disabled).toBe(true);
  });
});

describe('CartItemRow', () => {
  const item = { productId: 'p1', name: 'Amul Butter 100g', unitPricePaisa: 4500, quantity: 2 };

  it('out-of-stock line swaps the stepper for a labelled Remove + explains why', () => {
    const nodes = render(
      React.createElement(CartItemRow, {
        item: { ...item, available: 0 },
        onInc: () => undefined,
        onDec: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(nodes.find((n) => n.label === 'Remove Amul Butter 100g from cart')?.role).toBe('button');
    expect(nodes.find((n) => n.label === 'Amul Butter 100g, quantity 2, ₹90, out of stock')).toBeTruthy();
    expect(nodes.some((n) => n.label === 'Increase quantity')).toBe(false);
  });

  it('never announces a missing price as zero, and offers removal for a withdrawn dish', () => {
    const nodes = render(React.createElement(CartItemRow, {
      item: { productId: 'p1', name: 'Biryani', quantity: 2 },
      withdrawn: true,
      onInc: () => undefined, onDec: () => undefined, onRemove: () => undefined,
    }));
    expect(nodes.some((n) => n.label?.includes('₹0'))).toBe(false);
    expect(nodes.some((n) => n.label?.includes('This item is no longer available'))).toBe(true);
    expect(nodes.find((n) => n.label === 'Remove Biryani from cart')?.role).toBe('button');
    expect(nodes.some((n) => n.label === 'Increase quantity')).toBe(false);
  });

  it('in-stock line keeps the stepper and drops the OOS copy', () => {
    const nodes = render(
      React.createElement(CartItemRow, {
        item: { ...item, available: 5 },
        onInc: () => undefined,
        onDec: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(nodes.some((n) => n.label === 'Amul Butter 100g, ₹45, Increase quantity')).toBe(true);
    expect(nodes.some((n) => n.label === 'Amul Butter 100g, ₹45, Decrease quantity')).toBe(true);
    expect(nodes.some((n) => n.label === 'Remove Amul Butter 100g from cart')).toBe(false);
    expect(nodes.some((n) => n.label?.includes('out of stock'))).toBe(false);
  });
});
