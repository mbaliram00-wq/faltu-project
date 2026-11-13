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

function queueStorageKey(scope = 'anonymous'): string {
  return `${QUEUE_KEY}:${encodeURIComponent(scope)}`;
}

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

async function readQueue(scope = 'anonymous'): Promise<CartQueueOp[]> {
  const storageKey = queueStorageKey(scope);
  const raw = await AsyncStorage.getItem(storageKey);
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
  if (migrated) await AsyncStorage.setItem(storageKey, JSON.stringify(queue));
  return queue;
}

async function writeQueue(queue: CartQueueOp[], scope = 'anonymous'): Promise<void> {
  const storageKey = queueStorageKey(scope);
  if (queue.length === 0) {
    await AsyncStorage.removeItem(storageKey);
    return;
  }
  await AsyncStorage.setItem(storageKey, JSON.stringify(queue));
}

export async function enqueueCartOp(op: NewCartQueueOp, scope = 'anonymous'): Promise<void> {
  await serializeMutation(async () => {
    const queue = await readQueue(scope);
    const stamped: CartQueueOp = {
      ...op,
      queueId: newQueueId(),
      timestamp: Date.now(),
    };

    if (op.type === 'clear') {
      await writeQueue([stamped], scope);
      return;
    }

    if (op.type === 'remove' && op.productId) {
      // A remove supersedes every earlier queued mutation for this line.
      const filtered = queue.filter((queued) => queued.productId !== op.productId);
      filtered.push(stamped);
      await writeQueue(filtered, scope);
      return;
    }

    if (op.type === 'setQty' && op.productId) {
      // Keep an in-flight/stale acknowledgement from deleting this newer
      // target by assigning the replacement a fresh queueId.
      const filtered = queue.filter(
        (queued) => !(queued.type === 'setQty' && queued.productId === op.productId),
      );
      filtered.push(stamped);
      await writeQueue(filtered, scope);
      return;
    }

    // Adds are not coalesced: their request bodies and idempotency keys are
    // immutable across a lost response and the next replay attempt.
    queue.push(stamped);
    await writeQueue(queue, scope);
  });
}

/** Return the next persisted operation without removing it. */
export async function peekCartOp(scope = 'anonymous'): Promise<CartQueueOp | null> {
  await mutationTail;
  const queue = await readQueue(scope);
  return queue[0] ?? null;
}

/** Acknowledge exactly one operation; newer replacements remain queued. */
export async function acknowledgeCartOp(queueId: string, scope = 'anonymous'): Promise<void> {
  await serializeMutation(async () => {
    const queue = await readQueue(scope);
    await writeQueue(queue.filter((op) => op.queueId !== queueId), scope);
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
  scope = 'anonymous',
  isCurrentScope: () => boolean = () => true,
): Promise<CartQueueReplayResult> {
  let replayed = 0;
  let rejected = 0;

  for (;;) {
    if (!isCurrentScope()) return { replayed, rejected, blocked: true };
    const op = await peekCartOp(scope);
    if (!op) return { replayed, rejected, blocked: false };

    if (!isCurrentScope()) return { replayed, rejected, blocked: true };
    try {
      await apply(op);
    } catch (error) {
      if (!isCurrentScope() || isNetworkError(error)) {
        return { replayed, rejected, blocked: true };
      }
      await acknowledgeCartOp(op.queueId!, scope);
      rejected++;
      await onRejected?.(op, error);
      continue;
    }

    // An op that applied successfully counts as replayed and is acknowledged
    // even when the buyer switched mid-flight: success is success and the
    // op must not be re-sent on the next replay.
    await acknowledgeCartOp(op.queueId!, scope);
    replayed++;
    if (!isCurrentScope()) return { replayed, rejected, blocked: true };
  }
}

/** Legacy/test utility: atomically remove and return the complete queue. */
export async function dequeueCartOps(scope = 'anonymous'): Promise<CartQueueOp[]> {
  return serializeMutation(async () => {
    const queue = await readQueue(scope);
    await writeQueue([], scope);
    return queue;
  });
}

export async function cartQueueLength(scope = 'anonymous'): Promise<number> {
  await mutationTail;
  return (await readQueue(scope)).length;
}
