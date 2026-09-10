/**
 * Goal-based basket suggestions.
 * Maps a user-stated goal to a set of category hints the consumer uses to
 * search the catalog and assemble a basket. Categories are plain strings;
 * the consumer matches them against its own category taxonomy.
 *
 * Examples:
 *   "Movie night"  → popcorn, cola, chips, chocolate
 *   "Breakfast for the week" → bread, eggs, milk, butter, jam
 *   "Dinner for 4" → rice, dal, sabzi, roti, salad
 *   "Birthday party" → cake, snacks, cold drinks, ice cream
 *   "Monthly groceries" → staples rotation
 *
 * The consumer can add/remove/replace items; this module only suggests.
 */

export interface BasketGoal {
  id: string;
  label: string;
  icon: string;
  /** Plain-text category hints. Consumer maps to its catalog. */
  categories: string[];
  /** Suggested default people count for this goal. */
  defaultPeople: number;
}

const GOALS: Record<string, BasketGoal> = {
  'movie-night': {
    id: 'movie-night',
    label: 'Movie night',
    icon: 'film',
    categories: ['popcorn', 'chips', 'cola', 'cold-drinks', 'chocolate', 'ice-cream'],
    defaultPeople: 2,
  },
  'weekly-breakfast': {
    id: 'weekly-breakfast',
    label: 'Breakfast for the week',
    icon: 'coffee',
    categories: ['bread', 'eggs', 'milk', 'butter', 'jam', 'cereal'],
    defaultPeople: 2,
  },
  'dinner-for-4': {
    id: 'dinner-for-4',
    label: 'Dinner for 4',
    icon: 'utensils',
    categories: ['rice', 'roti', 'dal', 'sabzi', 'salad', 'curd'],
    defaultPeople: 4,
  },
  'birthday-party': {
    id: 'birthday-party',
    label: 'Birthday party',
    icon: 'cake',
    categories: ['cake', 'snacks', 'cold-drinks', 'ice-cream', 'candles', 'chips'],
    defaultPeople: 8,
  },
  'monthly-groceries': {
    id: 'monthly-groceries',
    label: 'Monthly groceries',
    icon: 'shopping-basket',
    categories: ['rice', 'atta', 'oil', 'dal', 'sugar', 'salt', 'spices', 'tea'],
    defaultPeople: 4,
  },
  'healthy-week': {
    id: 'healthy-week',
    label: 'Healthy week',
    icon: 'leaf',
    categories: ['fruits', 'salad', 'sprouts', 'yogurt', 'nuts', 'oats'],
    defaultPeople: 2,
  },
};

export function listGoals(): BasketGoal[] {
  return Object.values(GOALS);
}

export function findGoal(needle: string): BasketGoal | null {
  const n = needle.toLowerCase().trim();
  for (const g of Object.values(GOALS)) {
    if (g.id === n || g.label.toLowerCase() === n) return g;
    if (g.label.toLowerCase().includes(n) || n.includes(g.id)) return g;
  }
  return null;
}

export interface BasketItem {
  category: string;
  /** Suggested quantity (units depend on category). */
  quantity: number;
  /** Free-text note shown beside the suggestion. */
  note?: string;
}

export function suggestBasket(goal: BasketGoal, people: number = goal.defaultPeople): BasketItem[] {
  const scale = people / goal.defaultPeople;
  return goal.categories.map((cat, i) => {
    const baseQty = i === 0 ? 2 : 1;
    const qty = Math.max(1, Math.round(baseQty * scale));
    const note = scale > 1.2 ? `Scaled for ${people} people` : scale < 0.8 ? `Small basket for ${people}` : undefined;
    return { category: cat, quantity: qty, note };
  });
}

/** Compute basket total from a list of resolved items the consumer has priced. */
export interface PricedItem {
  category: string;
  quantity: number;
  unitPaisa: number;
  name: string;
}

export interface BasketTotal {
  itemCount: number;
  totalPaisa: number;
  perPersonPaisa: number | null;
}

export function basketTotal(items: PricedItem[], people: number | null): BasketTotal {
  const itemCount = items.reduce((n, i) => n + i.quantity, 0);
  const totalPaisa = items.reduce((s, i) => s + i.unitPaisa * i.quantity, 0);
  const perPersonPaisa = people && people > 0 ? Math.round(totalPaisa / people) : null;
  return { itemCount, totalPaisa, perPersonPaisa };
}
