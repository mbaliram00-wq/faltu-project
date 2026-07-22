import { prisma } from '@faltu/db';
import type { Order, CreateOrderInput } from './types.js';

function toOrder(row: {
  id: string;
  buyerId: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  createdAt: Date;
  updatedAt: Date;
  items: { productId: string; quantity: number; unitPricePaisa: number }[];
}): Order {
  return {
    id: row.id,
    buyerId: row.buyerId,
    storeId: row.storeId,
    status: row.status as Order['status'],
    totalPaisa: row.totalPaisa,
    items: row.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPricePaisa: i.unitPricePaisa })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function lookupProductPrice(productId: string): Promise<number> {
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { pricePaisa: true } });
  return product?.pricePaisa ?? 0;
}

export async function findOrderById(id: string): Promise<Order | null> {
  const row = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!row) return null;
  return toOrder(row);
}

export async function findOrdersByBuyer(buyerId: string): Promise<Order[]> {
  const rows = await prisma.order.findMany({
    where: { buyerId },
    include: { items: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toOrder);
}

export async function createOrder(
  input: CreateOrderInput,
  items: { productId: string; quantity: number; unitPricePaisa: number }[],
  totalPaisa: number,
): Promise<Order> {
  const row = await prisma.order.create({
    data: { buyerId: input.buyerId, storeId: input.storeId, totalPaisa, items: { create: items } },
    include: { items: true },
  });
  return toOrder(row);
}

export async function updateOrderStatus(id: string, status: string, actorId: string): Promise<Order | null> {
  const [row] = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findUnique({ where: { id }, include: { items: true } });
    if (!current) return [null];
    await tx.orderEvent.create({ data: { orderId: id, fromStatus: current.status, toStatus: status, actorId } });
    const updated = await tx.order.update({ where: { id }, data: { status }, include: { items: true } });
    return [updated];
  });
  if (!row) return null;
  return toOrder(row);
}
