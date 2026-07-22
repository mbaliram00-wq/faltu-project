import * as repo from './repository.js';
import type { Payment, CreateCheckoutInput } from './types.js';

export async function createCheckout(input: CreateCheckoutInput): Promise<Payment> {
  return repo.create(input);
}

export async function getPayment(id: string): Promise<Payment | null> {
  return repo.findById(id);
}

export async function confirmPayment(id: string, gatewayTxId: string): Promise<Payment | null> {
  const existing = await repo.findByGatewayTxId(gatewayTxId);
  if (existing) return existing;
  return repo.updateStatus(id, 'CONFIRMED', gatewayTxId);
}

export async function findByGatewayTxId(gatewayTxId: string): Promise<Payment | null> {
  return repo.findByGatewayTxId(gatewayTxId);
}
