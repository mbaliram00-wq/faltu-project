import { prisma } from '@faltu/db';

export async function getPicklist(
  orderId: string,
): Promise<{ orderId: string; items: { productId: string; quantity: number; picked: boolean }[] }> {
  const picklist = await prisma.picklist.findUnique({
    where: { orderId },
    include: { items: { select: { productId: true, quantity: true, picked: true } } },
  });
  if (!picklist) return { orderId, items: [] };
  return { orderId: picklist.orderId, items: picklist.items };
}
