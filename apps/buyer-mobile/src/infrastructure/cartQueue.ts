/**
 * cartQueue — offline cart mutation queue.
 * Stores failed cart operations in AsyncStorage; replays on reconnection.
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
  timestamp: number;
}

export async function enqueueCartOp(op: Omit<CartQueueOp, 'timestamp'>): Promise<void> {
  const existing = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: CartQueueOp[] = existing ? JSON.parse(existing) : [];
  queue.push({ ...op, timestamp: Date.now() });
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
