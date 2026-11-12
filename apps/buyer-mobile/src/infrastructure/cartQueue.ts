/**
 * cartQueue — buyer-scoped, serialized offline cart mutation queue.
 *
 * A queue is partitioned by the authenticated buyer subject. A different
 * signed-in account can never dequeue or replay another buyer's pending ops.
 * Replay peeks first and acknowledges only after the API operation succeeds;
 * a process crash or transient failure therefore leaves the operation durable.
 * The legacy unscoped queue is deliberately not migrated: it has no owner
 * metadata, so assigning it to the current account could leak buyer data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY_PREFIX = 'faltu:cart:queue:';
const BUYER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface CartQueueOp {
  type: 'add' | 'setQty' | 'remove' | 'clear';
  storeId?: string;
  productId?: string;
  quantity?: number;
  customizations?: { name: string; value: string; pricePaisa?: number }[];
  idempotencyKey?: string;
  timestamp: number;
}

let queueTail: Promise<void> = Promise.resolve();

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queueTail.then(work, work);
  queueTail = next.then(() => undefined, () => undefined);
  return next;
}

function storageKey(buyerId: string): string {
  if (!BUYER_ID_RE.test(buyerId)) {
    throw new Error('Offline cart queue requires an authenticated buyer UUID.');
  }
  return `${QUEUE_KEY_PREFIX}${buyerId.toLowerCase()}`;
}

async function readQueue(key: string): Promise<CartQueueOp[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error('Offline cart queue is corrupted.');
  return value as CartQueueOp[];
}

async function writeQueue(key: string, queue: CartQueueOp[]): Promise<void> {
  if (queue.length === 0) {
    await AsyncStorage.removeItem(key);
  } else {
    await AsyncStorage.setItem(key, JSON.stringify(queue));
  }
}

function sameOperation(a: CartQueueOp, b: CartQueueOp): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function enqueueCartOp(
  buyerId: string,
  op: Omit<CartQueueOp, 'timestamp'>,
): Promise<void> {
  const key = storageKey(buyerId);
  return serialized(async () => {
    const queue = await readQueue(key);
    const stamped: CartQueueOp = { ...op, timestamp: Date.now() };

    if (op.type === 'clear') {
      await writeQueue(key, [stamped]);
      return;
    }

    if (op.type === 'remove' && op.productId) {
      const filtered = queue.filter((item) => item.productId !== op.productId);
      filtered.push(stamped);
      await writeQueue(key, filtered);
      return;
    }

    if (op.type === 'setQty' && op.productId) {
      const filtered = queue.filter(
        (item) => !(item.type === 'setQty' && item.productId === op.productId),
      );
      filtered.push(stamped);
      await writeQueue(key, filtered);
      return;
    }

    // Do not merge adds. Each tap carries its own idempotency key and must
    // survive retry independently; merging could change an in-flight head.
    queue.push(stamped);
    await writeQueue(key, queue);
  });
}

/** Read the next operation without removing it; safe to retry after a crash. */
export function peekNextCartOp(buyerId: string): Promise<CartQueueOp | null> {
  const key = storageKey(buyerId);
  return serialized(async () => {
    const queue = await readQueue(key);
    return queue[0] ?? null;
  });
}

/**
 * Acknowledge only the exact queue head that was sent. If a newer user intent
 * replaced it while the request was in flight, leave that newer head intact.
 */
export function acknowledgeNextCartOp(buyerId: string, expected: CartQueueOp): Promise<boolean> {
  const key = storageKey(buyerId);
  return serialized(async () => {
    const queue = await readQueue(key);
    const head = queue[0];
    if (!head || !sameOperation(head, expected)) return false;
    queue.shift();
    await writeQueue(key, queue);
    return true;
  });
}

/** Compatibility helper for tests and explicit per-buyer queue inspection. */
export function dequeueCartOps(buyerId: string): Promise<CartQueueOp[]> {
  const key = storageKey(buyerId);
  return serialized(async () => {
    const queue = await readQueue(key);
    await writeQueue(key, []);
    return queue;
  });
}

export function cartQueueLength(buyerId: string): Promise<number> {
  const key = storageKey(buyerId);
  return serialized(async () => (await readQueue(key)).length);
}
