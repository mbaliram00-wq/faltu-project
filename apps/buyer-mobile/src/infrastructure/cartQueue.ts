/**
 * cartQueue — buyer-scoped, serialized offline cart mutation queue.
 *
 * A queue is partitioned by the authenticated buyer subject. A different
 * signed-in account can never dequeue or replay another buyer's pending ops.
 * The legacy unscoped queue is deliberately not migrated: it has no owner
 * metadata, so assigning it to the current account could leak buyer data.
 * Storage access is serialized within this JS runtime.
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

function sameCustomizations(
  a?: CartQueueOp['customizations'],
  b?: CartQueueOp['customizations'],
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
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

    if (op.type === 'add' && op.storeId && op.productId) {
      const last = queue[queue.length - 1];
      if (
        last &&
        last.type === 'add' &&
        last.storeId === op.storeId &&
        last.productId === op.productId &&
        last.idempotencyKey === op.idempotencyKey &&
        sameCustomizations(last.customizations, op.customizations)
      ) {
        last.quantity = (last.quantity ?? 1) + (op.quantity ?? 1);
        last.timestamp = Date.now();
        await writeQueue(key, queue);
        return;
      }
    }

    queue.push(stamped);
    await writeQueue(key, queue);
  });
}

/** Remove and return only the next operation for this buyer, retaining FIFO order. */
export function dequeueNextCartOp(buyerId: string): Promise<CartQueueOp | null> {
  const key = storageKey(buyerId);
  return serialized(async () => {
    const queue = await readQueue(key);
    const next = queue.shift() ?? null;
    await writeQueue(key, queue);
    return next;
  });
}

/** Restore failed operations ahead of newer operations for this same buyer. */
export function prependCartOps(buyerId: string, ops: CartQueueOp[]): Promise<void> {
  const key = storageKey(buyerId);
  if (ops.length === 0) return Promise.resolve();
  return serialized(async () => {
    const queue = await readQueue(key);
    await writeQueue(key, [...ops, ...queue]);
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
