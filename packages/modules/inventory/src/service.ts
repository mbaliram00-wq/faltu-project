import { prisma } from '@faltu/db';
import type { InventoryLevel } from './types.js';
import type { Prisma } from '@faltu/db';

export async function getLevel(storeId: string, productId: string): Promise<InventoryLevel> {
  const rows = await prisma.stockSlot.groupBy({
    by: ['status'],
    where: { storeId, productId },
    _sum: { quantity: true },
  });
  const available = rows.find((r: { status: string }) => r.status === 'AVAILABLE')?._sum.quantity ?? 0;
  const reserved = rows
    .filter((r: { status: string }) => r.status === 'SOFT' || r.status === 'HARD')
    .reduce((s: number, r: { _sum: { quantity: number | null } }) => s + (r._sum.quantity ?? 0), 0);
  return { productId, storeId, available, reserved };
}

export async function reserve(productId: string, storeId: string, quantity: number): Promise<boolean> {
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const slot = await tx.stockSlot.findFirst({ where: { storeId, productId, status: 'AVAILABLE' } });
      if (!slot || slot.quantity < quantity) throw new Error('Insufficient stock');
      await tx.stockSlot.update({ where: { id: slot.id }, data: { quantity: { decrement: quantity } } });
      await tx.stockSlot.create({ data: { storeId, productId, quantity, status: 'HARD' } });
    });
    return true;
  } catch {
    return false;
  }
}
