export interface RefundCaseCandidate {
  id: string;
  orderId: string | null;
  buyerId: string | null;
  riderId: string | null;
  intent: string;
  status: string;
}

/**
 * Return the authorization case id only when the selected case is a valid
 * refund-intent case for this exact order. The server remains authoritative.
 */
export function refundCaseIdForOrder(
  candidate: RefundCaseCandidate | null | undefined,
  orderId: string,
  buyerId: string,
): string | null {
  if (!candidate || candidate.intent !== 'refund' || candidate.orderId !== orderId) return null;
  if (candidate.buyerId !== buyerId || candidate.riderId !== null) return null;
  if (candidate.status !== 'OPEN' && candidate.status !== 'RESOLVED') return null;
  return candidate.id;
}
