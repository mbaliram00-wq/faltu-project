/**
 * Page metadata — one title + one description per screen. The consumer
 * maps to <title> + <meta name="description"> (web) or navigation bar
 * title (mobile). Skill says "one h1 per page" + consistent titles.
 */

import type { ScreenId } from './screens.js';

export interface PageMeta {
  screenId: ScreenId;
  title: string;
  description: string;
}

const TITLES: Record<ScreenId, { title: string; description: string }> = {
  Home: { title: 'Faltu — quick grocery delivery', description: 'Order groceries and essentials delivered in 10 minutes.' },
  Search: { title: 'Search — Faltu', description: 'Find restaurants and dishes near you.' },
  Cart: { title: 'Your cart — Faltu', description: 'Review items and checkout.' },
  Checkout: { title: 'Checkout — Faltu', description: 'Delivery address, payment, and order review.' },
  OrderTracking: { title: 'Order tracking — Faltu', description: 'Live status of your order.' },
  Orders: { title: 'Your orders — Faltu', description: 'Past orders and reorders.' },
  Returns: { title: 'Returns — Faltu', description: 'Return items from recent orders.' },
  Profile: { title: 'Profile — Faltu', description: 'Account, addresses, and preferences.' },
  Help: { title: 'Help — Faltu', description: 'FAQ, contact support, and safety.' },
  Notifications: { title: 'Notifications — Faltu', description: 'Order updates, streak, and challenges.' },
};

const MAX_TITLE = 60;
const MAX_DESC = 160;

export function pageMeta(screenId: ScreenId): PageMeta {
  const m = TITLES[screenId];
  if (m.title.length > MAX_TITLE) throw new Error(`Page title too long for ${screenId}`);
  if (m.description.length > MAX_DESC) throw new Error(`Page description too long for ${screenId}`);
  return { screenId, ...m };
}
