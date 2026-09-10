import type { Order } from '@faltu/api-client';

let cachedOrders: Order[] = [];
let cacheTime = 0;
const CACHE_TTL_MS = 30_000;

export function getCachedOrders(): Order[] {
  if (Date.now() - cacheTime < CACHE_TTL_MS) return cachedOrders;
  return [];
}

export function setCachedOrders(orders: Order[]): void {
  cachedOrders = orders;
  cacheTime = Date.now();
}

export function clearCachedOrders(): void {
  cachedOrders = [];
  cacheTime = 0;
}
