/**
 * categoryIcon — shared keyword → Feather icon map for category tiles.
 * One vocabulary across the rail and the grid: a category never shows two
 * different glyphs depending on where you met it.
 */
import type React from 'react';
import type { Feather } from '@expo/vector-icons';

type FeatherName = React.ComponentProps<typeof Feather>['name'];

const ICONS: { match: RegExp; icon: FeatherName }[] = [
  { match: /dairy|milk|curd|paneer|cheese/i, icon: 'droplet' },
  { match: /bakery|bread|bun|cake/i, icon: 'coffee' },
  { match: /fruit|vegetable|veg|produce|fresh/i, icon: 'sun' },
  { match: /snack|chips|biscuit|namkeen/i, icon: 'package' },
  { match: /drink|beverage|juice|water|tea|coffee/i, icon: 'coffee' },
  { match: /meat|chicken|fish|egg/i, icon: 'target' },
  { match: /personal|care|beauty|hygiene/i, icon: 'heart' },
  { match: /clean|home|household/i, icon: 'home' },
  { match: /baby|kid/i, icon: 'smile' },
  { match: /pharma|medicine|health/i, icon: 'plus-circle' },
];

export function categoryIcon(name: string): FeatherName {
  return ICONS.find((i) => i.match.test(name))?.icon ?? 'shopping-bag';
}
