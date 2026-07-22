import * as repo from './repository.js';
import { canTransition } from './state-machine.js';
import type { Order, CreateOrderInput } from './types.js';

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  const items = await Promise.all(
    input.items.map(async (item) => {
      const price = await repo.lookupProductPrice(item.productId);
      return { ...item, unitPricePaisa: price };
    }),
  );
  const totalPaisa = items.reduce((sum, i) => sum + i.unitPricePaisa * i.quantity, 0);
  return repo.createOrder(input, items, totalPaisa);
}

export async function getOrder(id: string): Promise<Order | null> {
  return repo.findOrderById(id);
}

export async function listOrders(buyerId: string): Promise<Order[]> {
  return repo.findOrdersByBuyer(buyerId);
}

export async function transitionOrder(id: string, status: string, actorId: string): Promise<Order | null> {
  const current = await repo.findOrderById(id);
  if (!current) return null;
  if (!canTransition(current.status, status)) return null;
  return repo.updateOrderStatus(id, status, actorId);
}
