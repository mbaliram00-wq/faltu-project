/**
 * Server-authoritative proof policy (P0).
 *
 * COD orders and high-value orders require an OTP proof (recipient
 * verification). Photo/signature proof is permitted for the rest, but only when
 * the evidence is server-stored (see proof.ts).
 */
import type { Order } from './types.js';

export const HIGH_VALUE_THRESHOLD_PAISA = 50_000;

export function requiredProofType(order: Pick<Order, 'paymentMethod' | 'totalPaisa'>): 'OTP' | null {
  if (order.paymentMethod === 'COD') return 'OTP';
  if (order.totalPaisa >= HIGH_VALUE_THRESHOLD_PAISA) return 'OTP';
  return null;
}