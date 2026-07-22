import { prisma } from '@faltu/db';
import type { CreateCheckoutInput, Payment } from './types.js';

function toPayment(row: {
  id: string;
  orderId: string;
  userId: string;
  amountPaisa: number;
  status: string;
  provider: string;
  gatewayTxId: string | null;
  createdAt: Date;
  updatedAt: Date;
}): Payment {
  return {
    id: row.id,
    orderId: row.orderId,
    userId: row.userId,
    amountPaisa: row.amountPaisa,
    status: row.status as Payment['status'],
    provider: row.provider,
    gatewayTxId: row.gatewayTxId ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findById(id: string): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({ where: { id } });
  if (!row) return null;
  return toPayment(row);
}

export async function findByGatewayTxId(gatewayTxId: string): Promise<Payment | null> {
  const row = await prisma.payment.findFirst({ where: { gatewayTxId } });
  if (!row) return null;
  return toPayment(row);
}

export async function create(input: CreateCheckoutInput): Promise<Payment> {
  const row = await prisma.payment.create({
    data: {
      orderId: input.orderId,
      userId: input.userId,
      amountPaisa: input.amountPaisa,
      provider: input.provider,
      status: 'PENDING',
    },
  });
  return toPayment(row);
}

export async function updateStatus(id: string, status: string, gatewayTxId?: string): Promise<Payment | null> {
  const [row] = await prisma.$transaction(async (tx) => {
    if (gatewayTxId)
      await tx.processedWebhook
        .upsert({ where: { gatewayTxId }, create: { gatewayTxId }, update: {} })
        .catch(() => undefined);
    const updated = await tx.payment.update({
      where: { id },
      data: { status, ...(gatewayTxId ? { gatewayTxId } : {}) },
    });
    return [updated];
  });
  return toPayment(row);
}
