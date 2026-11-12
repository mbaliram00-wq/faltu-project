/**
 * cartQueue — offline cart mutations persisted in AsyncStorage.
 *
 * Replay is at-least-once: an operation stays persisted until the server
 * acknowledges it. Add operations retain their original idempotency key,
 * while setQty/remove/clear are naturally repeatable operations.
 *
 * We intentionally do not merge separate adds: each user action has its own
 * idempotency key and must retain the exact request body on a retry.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = 'faltu:cart:queue';

export interface CartQueueOp {
  /** Stable identity used to acknowledge one operation without clearing newer intent. */
  queueId?: string;
  type: 'add' | 'setQty' | 'remove' | 'clear';
  storeId?: string;
  productId?: string;
  quantity?: number;
  customizations?: { name: string; value: string; pricePaisa?: number }[];
  idempotencyKey?: string;
  timestamp: number;
}

type NewCartQueueOp = Omit<CartQueueOp, 'queueId' | 'timestamp'>;

export function isRetryableCartError(error: unknown): boolean {
  const message = String((error as Error)?.message ?? error).toLowerCase();
  return [
    'network',
    'fetch',
    'econnrefused',
    'econnreset',
    'enotfound',
    'etimedout',
    'timeout',
    'socket',
    'connect',
    'aborted',
  ].some((pattern) => message.includes(pattern))
    || ['http 408', 'http 429', 'http 500', 'http 502', 'http 503', 'http 504'].some((status) => message.includes(status));
}

let mutationTail: Promise<void> = Promise.resolve();

function serializeMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(operation, operation);
  mutationTail = result.then(() => undefined, () => undefined);
  return result;
}

function newQueueId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function readQueue(): Promise<CartQueueOp[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];

  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('Invalid persisted cart queue: expected an array.');
  }

  let migrated = false;
  const queue = parsed.map((value, index) => {
    if (!value || typeof value !== 'object') {
      throw new Error(`Invalid persisted cart queue entry at index ${index}.`);
    }
    const op = value as CartQueueOp;
    if (!['add', 'setQty', 'remove', 'clear'].includes(op.type)) {
      throw new Error(`Invalid persisted cart queue operation at index ${index}.`);
    }
    if (typeof op.queueId === 'string' && op.queueId.length > 0) return op;
    migrated = true;
    return { ...op, queueId: newQueueId() };
  });

  // Older installs persisted entries without queueId. Migrate in place so
  // subsequent acknowledgements are safe across concurrent UI mutations.
  if (migrated) await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return queue;
}

async function writeQueue(queue: CartQueueOp[]): Promise<void> {
  if (queue.length === 0) {
    await AsyncStorage.removeItem(QUEUE_KEY);
    return;
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function enqueueCartOp(op: NewCartQueueOp): Promise<void> {
  await serializeMutation(async () => {
    const queue = await readQueue();
    const stamped: CartQueueOp = {
      ...op,
      queueId: newQueueId(),
      timestamp: Date.now(),
    };

    if (op.type === 'clear') {
      await writeQueue([stamped]);
      return;
    }

    if (op.type === 'remove' && op.productId) {
      // A remove supersedes every earlier queued mutation for this line.
      const filtered = queue.filter((queued) => queued.productId !== op.productId);
      filtered.push(stamped);
      await writeQueue(filtered);
      return;
    }

    if (op.type === 'setQty' && op.productId) {
      // Keep an in-flight/stale acknowledgement from deleting this newer
      // target by assigning the replacement a fresh queueId.
      const filtered = queue.filter(
        (queued) => !(queued.type === 'setQty' && queued.productId === op.productId),
      );
      filtered.push(stamped);
      await writeQueue(filtered);
      return;
    }

    // Adds are not coalesced: their request bodies and idempotency keys are
    // immutable across a lost response and the next replay attempt.
    queue.push(stamped);
    await writeQueue(queue);
  });
}

/** Return the next persisted operation without removing it. */
export async function peekCartOp(): Promise<CartQueueOp | null> {
  await mutationTail;
  const queue = await readQueue();
  return queue[0] ?? null;
}

/** Acknowledge exactly one operation; newer replacements remain queued. */
export async function acknowledgeCartOp(queueId: string): Promise<void> {
  await serializeMutation(async () => {
    const queue = await readQueue();
    await writeQueue(queue.filter((op) => op.queueId !== queueId));
  });
}

export interface CartQueueReplayResult {
  replayed: number;
  rejected: number;
  blocked: boolean;
}

/**
 * Replay in FIFO order. A transient failure leaves the failed item and every
 * later item persisted. A permanent server rejection is acknowledged and
 * reported so a caller can reconcile the authoritative cart.
 */
export async function replayCartQueue(
  apply: (op: CartQueueOp) => Promise<void>,
  isNetworkError: (error: unknown) => boolean,
  onRejected?: (op: CartQueueOp, error: unknown) => Promise<void> | void,
): Promise<CartQueueReplayResult> {
  let replayed = 0;
  let rejected = 0;

  for (;;) {
    const op = await peekCartOp();
    if (!op) return { replayed, rejected, blocked: false };

    try {
      await apply(op);
    } catch (error) {
      if (isNetworkError(error)) {
        return { replayed, rejected, blocked: true };
      }
      await acknowledgeCartOp(op.queueId!);
      rejected++;
      await onRejected?.(op, error);
      continue;
    }

    await acknowledgeCartOp(op.queueId!);
    replayed++;
  }
}

/** Legacy/test utility: atomically remove and return the complete queue. */
export async function dequeueCartOps(): Promise<CartQueueOp[]> {
  return serializeMutation(async () => {
    const queue = await readQueue();
    await writeQueue([]);
    return queue;
  });
}

export async function cartQueueLength(): Promise<number> {
  await mutationTail;
  return (await readQueue()).length;
}
