/**
 * Returns operational counters.
 *
 * The authoritative return-processing boundary is the returns module: a
 * request is created PENDING and leaves that state through inspect/resolve
 * (RESOLVED) or cancel (CANCELLED). A request still PENDING past the ageing
 * window is an ops backlog — that is what the ReturnsBacklog alert watches.
 */
import { prisma } from '@faltu/db';

/** A PENDING return older than this is an ops backlog (matches the alert). */
export const RETURN_STUCK_AFTER_MS = 2 * 60 * 60 * 1000;

export interface StuckReturnsOpts {
  /** Ageing window; defaults to two hours. */
  olderThanMs?: number;
  /** Clock seam (tests). */
  now?: Date;
}

/** Count return requests still awaiting ops past the ageing window. */
export async function countStuckReturns(opts: StuckReturnsOpts = {}): Promise<number> {
  const olderThanMs = opts.olderThanMs ?? RETURN_STUCK_AFTER_MS;
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - olderThanMs);
  return prisma.returnRequest.count({
    where: { status: 'PENDING', createdAt: { lte: cutoff } },
  });
}
