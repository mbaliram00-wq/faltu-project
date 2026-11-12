/**
 * cartQueue — serialized offline cart mutation queue in AsyncStorage.
 *
 * All storage reads/writes are serialized within this JS runtime. Replay takes
 * one operation at a time; a transient failure can be prepended ahead of any
 * newer operations added while the request was in flight.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = 'faltu:cart:queue';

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

async function readQueue(): Promise<CartQueueOp[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error('Offline cart queue is corrupted.');
  return value as CartQueueOp[];
}

async function writeQueue(queue: CartQueueOp[]): Promise<void> {
  if (queue.length === 0) {
    await AsyncStorage.removeItem(QUEUE_KEY);
  } else {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  }
}

function sameCustomizations(
  a?: CartQueueOp['customizations'],
  b?: CartQueueOp['customizations'],
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function enqueueCartOp(op: Omit<CartQueueOp, 'timestamp'>): Promise<void> {
  return serialized(async () => {
    const queue = await readQueue();
    const stamped: CartQueueOp = { ...op, timestamp: Date.now() };

    if (op.type === 'clear') {
      await writeQueue([stamped]);
      return;
    }

    if (op.type === 'remove' && op.productId) {
      const filtered = queue.filter((item) => item.productId !== op.productId);
      filtered.push(stamped);
      await writeQueue(filtered);
      return;
    }

    if (op.type === 'setQty' && op.productId) {
      const filtered = queue.filter(
        (item) => !(item.type === 'setQty' && item.productId === op.productId),
      );
      filtered.push(stamped);
      await writeQueue(filtered);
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
        await writeQueue(queue);
        return;
      }
    }

    queue.push(stamped);
    await writeQueue(queue);
  });
}

/** Remove and return only the next operation, retaining FIFO order. */
export function dequeueNextCartOp(): Promise<CartQueueOp | null> {
  return serialized(async () => {
    const queue = await readQueue();
    const next = queue.shift() ?? null;
    await writeQueue(queue);
    return next;
  });
}

/** Restore failed operations ahead of anything queued during an in-flight request. */
export function prependCartOps(ops: CartQueueOp[]): Promise<void> {
  if (ops.length === 0) return Promise.resolve();
  return serialized(async () => {
    const queue = await readQueue();
    await writeQueue([...ops, ...queue]);
  });
}

/** Compatibility helper for tests and explicit queue inspection. */
export function dequeueCartOps(): Promise<CartQueueOp[]> {
  return serialized(async () => {
    const queue = await readQueue();
    await writeQueue([]);
    return queue;
  });
}

export function cartQueueLength(): Promise<number> {
  return serialized(async () => (await readQueue()).length);
}
