/**
 * Component registry — maps SDUI block type discriminators to React components.
 * Each component is lazy-loaded for code splitting.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { lazy, type ComponentType } from 'react';

const registry: Record<string, React.LazyExoticComponent<ComponentType<any>>> = {};

function register(type: string, loader: () => Promise<{ default: ComponentType<any> }>) {
  registry[type] = lazy(loader);
}

register('banner', () => import('./blocks/BannerBlock'));
register('rail', () => import('./blocks/RailBlock'));
register('grid', () => import('./blocks/GridBlock'));
register('product-list', () => import('./blocks/ProductListBlock'));
register('cart-summary', () => import('./blocks/CartSummaryBlock'));
register('spacer', () => import('./blocks/SpacerBlock'));

/**
 * Resolve a block type to its React component.
 * Returns null if no component is registered for the type.
 */
export function resolveBlock(type: string): ComponentType<any> | null {
  return registry[type] ?? null;
}

/**
 * List all registered block types (useful for debugging).
 */
export function listBlockTypes(): string[] {
  return Object.keys(registry);
}
