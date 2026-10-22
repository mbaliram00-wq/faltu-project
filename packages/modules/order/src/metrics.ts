/**
 * Order operational counters.
 *
 * Substitution rate = grocery orders that had a substitution / grocery orders
 * created, over a fixed window. Both numbers are derived from the database at
 * scrape time, so every creation path counts exactly once (no counter
 * lifecycle, no double counting on retries or replayed events).
 *
 * "Grocery" = a dark store: `Store.cuisine` is null (a menu store has no pick
 * floor, so its items can never be substituted).
 */
import { prisma } from '@faltu/db';

/** Window the substitution-rate alert looks at. */
export const SUBSTITUTION_WINDOW_MS = 60 * 60 * 1000;

export interface SubstitutionWindowCounts {
  /** Grocery orders created inside the window. */
  created: number;
  /** Of those, how many ended up with at least one substituted line. */
  substituted: number;
  /** Window actually applied (ms). */
  windowMs: number;
}

export interface SubstitutionWindowOpts {
  windowMs?: number;
  /** Clock seam (tests). */
  now?: Date;
}

export async function countGrocerySubstitutionWindow(
  opts: SubstitutionWindowOpts = {},
): Promise<SubstitutionWindowCounts> {
  const windowMs = opts.windowMs ?? SUBSTITUTION_WINDOW_MS;
  const now = opts.now ?? new Date();
  const since = new Date(now.getTime() - windowMs);
  const grocery = { createdAt: { gte: since }, store: { cuisine: null } };

  const created = await prisma.order.count({ where: grocery });
  const substitutedLines = await prisma.orderItem.findMany({
    where: { substituteOfProductId: { not: null }, order: grocery },
    distinct: ['orderId'],
    select: { orderId: true },
  });
  // De-duplicate defensively: an order with three swapped lines is ONE order.
  const substituted = new Set(substitutedLines.map((l) => l.orderId)).size;
  return { created, substituted, windowMs };
}
