/**
 * Loading skeleton view-model — one per screen. The skill mandates
 * "skeleton loading (not spinners for content)" + "aria-busy=true" +
 * descriptive aria-label. Each screen gets a list of skeleton blocks
 * the consumer renders as shimmering placeholders.
 */

import type { ScreenId } from './screens.js';

export type SkeletonBlockKind = 'text' | 'heading' | 'image' | 'button' | 'avatar' | 'divider';

export interface SkeletonBlock {
  kind: SkeletonBlockKind;
  /** Approximate width as a fraction of the row (0-1). */
  widthRatio: number;
  /** Stack height in px (consumer may animate). */
  heightPx: number;
}

export interface SkeletonConfig {
  screenId: ScreenId;
  blocks: SkeletonBlock[];
  /** Status for aria-busy + aria-label. */
  statusText: string;
}

const SHORT = 0.6;
const MED = 0.8;
const FULL = 1;

function text(w: number = MED): SkeletonBlock { return { kind: 'text', widthRatio: w, heightPx: 16 }; }
function heading(): SkeletonBlock { return { kind: 'heading', widthRatio: 0.6, heightPx: 24 }; }
function image(h = 120): SkeletonBlock { return { kind: 'image', widthRatio: FULL, heightPx: h }; }
function button(): SkeletonBlock { return { kind: 'button', widthRatio: 0.4, heightPx: 44 }; }
function avatar(): SkeletonBlock { return { kind: 'avatar', widthRatio: 0.15, heightPx: 40 }; }
function divider(): SkeletonBlock { return { kind: 'divider', widthRatio: FULL, heightPx: 1 }; }

const CONFIGS: Record<ScreenId, SkeletonBlock[]> = {
  Home: [heading(), text(SHORT), image(), text(), text(MED), button()],
  Search: [heading(), text(SHORT), text(SHORT), text(MED), divider(), text(), text()],
  Cart: [heading(), text(SHORT), text(MED), button(), divider(), text(), text(), button()],
  Checkout: [heading(), text(SHORT), text(), text(), divider(), text(), text(), button()],
  OrderTracking: [heading(), text(), divider(), text(), text(), text()],
  Orders: [heading(), divider(), avatar(), text(), text(SHORT), divider(), avatar(), text(), text(SHORT)],
  Returns: [heading(), text(SHORT), text(), text(MED), button()],
  Profile: [avatar(), text(), text(SHORT), divider(), text(), text(), text()],
  Help: [heading(), divider(), text(), text(), text(), text()],
  Notifications: [heading(), divider(), text(), text(SHORT), divider(), text(), text(SHORT)],
};

export function loadingSkeleton(screenId: ScreenId): SkeletonConfig {
  return {
    screenId,
    blocks: CONFIGS[screenId],
    statusText: `Loading ${screenId}`,
  };
}
