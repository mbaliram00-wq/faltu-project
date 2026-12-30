/**
 * `@faltu/buyer-app` — headless buyer domain helpers consumed by buyer-web.
 * UI-agnostic: pure functions + view models only.
 */

export { etaRangeLabel } from './eta-range.js';
export type { EtaRange } from './eta-range.js';
export { buildReorderCard, pickReorderSource } from './reorder-card.js';
export type { ReorderCard, LastOrderInput, ReorderSourceOrder } from './reorder-card.js';
export { cartAddFeedback } from './cart-micro.js';
export type { CartAddFeedback } from './cart-micro.js';
export { cartStockForLines, stepperState } from './cart-stepper.js';
export type { StepperState, StepperProduct } from './cart-stepper.js';
export { COLOR, SPACING, RADIUS, TYPE, DURATION, ELEVATION } from './design-tokens.js';
export type { ColorToken, SpacingToken, RadiusToken, TypeSize } from './design-tokens.js';
export { parseSearchIntent, intentSummary, parseShoppingList, normalizeLexicon } from './search-intent.js';
export type { SearchIntent, MealTime, DietTag, ShoppingItem } from './search-intent.js';
export { listGoals, findGoal, suggestBasket, basketTotal } from './basket-goal.js';
export type { BasketGoal, BasketItem, PricedItem, BasketTotal } from './basket-goal.js';
export { thresholdNudge } from './threshold-nudge.js';
export type { ThresholdOffer, NudgeView } from './threshold-nudge.js';
export { reorderSuggestions } from './reorder-suggestions.js';
export type { OrderRecord, ReorderSuggestion, ReorderKind, ReorderListOpts } from './reorder-suggestions.js';
export { perUnitPrice } from './per-unit-price.js';
export type { UnitPrice, BaseUnit } from './per-unit-price.js';
export { stockBadge } from './stock-badge.js';
export type { StockState, StockBadge } from './stock-badge.js';
export { frequentlyBoughtTogether } from './frequently-bought-together.js';
export type { FbtCandidate, FbtSuggestion, FbtOpts } from './frequently-bought-together.js';
export { substitutionCard, substitutionScore } from './substitution-card.js';
export type { OrderItem, SubstitutionCandidate, SubstitutionCard } from './substitution-card.js';
export { contextualChips } from './contextual-chips.js';
export type { ContextualChip } from './contextual-chips.js';
