/**
 * Server-Driven UI schema — JSON config describes the entire homepage layout.
 * Backend sends block definitions; frontend has a component registry that
 * maps @type discriminators to React components. A recursive renderer walks
 * the tree and renders corresponding components.
 *
 * Inspired by Swiggy's Gandalf widget system.
 */

/** Base fields shared by all block types. */
interface BlockBase {
  id: string;
  /** Override visibility — defaults to true. */
  visible?: boolean;
}

/** Store item in a feed section. */
export interface FeedStoreItem {
  id: string;
  name: string;
  imageUrl: string | null;
  rating: number | null;
  ratingCount: number;
  cuisine: string | null;
  etaMinutes: number;
  priceLevel: number;
  tags: string[];
}

/** Banner/promo hero block. */
export interface BannerBlock extends BlockBase {
  type: 'banner';
  title: string;
  subtitle: string;
  gradient: string;
  cta?: string;
  target?: string;
  imageUrl?: string;
}

/** Horizontal-scroll rail of store cards. */
export interface RailBlock extends BlockBase {
  type: 'rail';
  title: string;
  emoji?: string;
  items: FeedStoreItem[];
}

/** Grid layout (e.g., category grid). */
export interface GridBlock extends BlockBase {
  type: 'grid';
  title?: string;
  columns?: number;
  items: GridItem[];
}

export interface GridItem {
  id: string;
  label: string;
  icon?: string;
  imageUrl?: string;
  target?: string;
}

/** Product list block — fetches from API. */
export interface ProductListBlock extends BlockBase {
  type: 'product-list';
  storeId?: string;
  category?: string;
  sort?: string;
  title?: string;
}

/** Cart summary block. */
export interface CartSummaryBlock extends BlockBase {
  type: 'cart-summary';
}

/** Vertical spacer. */
export interface SpacerBlock extends BlockBase {
  type: 'spacer';
  height?: number;
}

/** Custom component block — maps to a registered component name. */
export interface CustomBlock extends BlockBase {
  type: 'custom';
  component: string;
  props?: Record<string, unknown>;
}

/** Union of all block types. */
export type SDUIBlock =
  | BannerBlock
  | RailBlock
  | GridBlock
  | ProductListBlock
  | CartSummaryBlock
  | SpacerBlock
  | CustomBlock;

/** Top-level layout definition. */
export interface SDUILayout {
  version: 1;
  blocks: SDUIBlock[];
  updatedAt?: string;
}

/** Discriminator → component type mapping. */
export const BLOCK_TYPES = [
  'banner',
  'rail',
  'grid',
  'product-list',
  'cart-summary',
  'spacer',
  'custom',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];
