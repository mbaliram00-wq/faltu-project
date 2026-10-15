/**
 * `@faltu/buyer-app` — headless buyer domain helpers consumed by buyer-web.
 * UI-agnostic: pure functions + view models only.
 */
export { etaRangeLabel } from './eta-range.js';
export { buildReorderCard, pickReorderSource } from './reorder-card.js';
export { cartAddFeedback } from './cart-micro.js';
export { stepperState } from './cart-stepper.js';
export { COLOR, SPACING, RADIUS, TYPE, DURATION, ELEVATION } from './design-tokens.js';
export { parseSearchIntent, intentSummary, parseShoppingList, normalizeLexicon } from './search-intent.js';
export { listGoals, findGoal, suggestBasket, basketTotal } from './basket-goal.js';
export { thresholdNudge } from './threshold-nudge.js';
export { reorderSuggestions } from './reorder-suggestions.js';
export { perUnitPrice } from './per-unit-price.js';
export { stockBadge } from './stock-badge.js';
export { frequentlyBoughtTogether } from './frequently-bought-together.js';
export { substitutionCard, substitutionScore } from './substitution-card.js';
export { contextualChips } from './contextual-chips.js';
//# sourceMappingURL=index.js.map