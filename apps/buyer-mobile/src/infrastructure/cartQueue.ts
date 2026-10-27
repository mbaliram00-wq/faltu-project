/**
 * cartQueue — offline cart mutation queue.
 * Stores failed cart operations in AsyncStorage; replays on reconnection.
 *
 * Operations are coalesced so a reconnecting client never replays a stale
 * intermediate target or a duplicated increment:
 *   - `clear` discards every pending op.
 *   - `remove` discards earlier ops for the same product (remove wins).
 *   - `setQty` replaces any earlier `setQty` for the same product.
 *   - consecutive `add`s for the same store/product/customizations merge.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = 'faltu:cart:queue';

export interface CartQueueOp {
  type: 'add' | 'setQty' | 'remove' | 'clear';
  storeId?: string;
  productId?: string;
  quantity?: number;
  /** Zomato parity: add-on lines replay their customization too. */
  customizations?: { name: string; value: string; pricePaisa?: number }[];
  idempotencyKey?: string;
  timestamp: number;
}

function sameCustomizations(
  a?: CartQueueOp['customizations'],
  b?: CartQueueOp['customizations'],
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function enqueueCartOp(op: Omit<CartQueueOp, 'timestamp'>): Promise<void> {
  const existing = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: CartQueueOp[] = existing ? JSON.parse(existing) : [];
  const stamped: CartQueueOp = { ...op, timestamp: Date.now() };

  if (op.type === 'clear') {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([stamped]));
    return;
  }

  if (op.type === 'remove' && op.productId) {
    const filtered = queue.filter((o) => o.productId !== op.productId);
    filtered.push(stamped);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(filtered));
    return;
  }

  if (op.type === 'setQty' && op.productId) {
    const filtered = queue.filter(
      (o) => !(o.type === 'setQty' && o.productId === op.productId),
    );
    filtered.push(stamped);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(filtered));
    return;
  }

  if (op.type === 'add' && op.storeId && op.productId) {
    const last = queue[queue.length - 1];
    if (
      last &&
      last.type === 'add' &&
      last.storeId === op.storeId &&
      last.productId === op.productId &&
      sameCustomizations(last.customizations, op.customizations)
    ) {
      last.quantity = (last.quantity ?? 1) + (op.quantity ?? 1);
      last.timestamp = Date.now();
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      return;
    }
  }

  queue.push(stamped);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function dequeueCartOps(): Promise<CartQueueOp[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  const queue: CartQueueOp[] = JSON.parse(raw);
  await AsyncStorage.removeItem(QUEUE_KEY);
  return queue;
}

export async function cartQueueLength(): Promise<number> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return 0;
  const queue: CartQueueOp[] = JSON.parse(raw);
  return queue.length;
}
