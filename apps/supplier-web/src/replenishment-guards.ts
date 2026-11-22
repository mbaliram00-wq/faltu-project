/**
 * UI-only safety gate for a physical supplier receipt. Backend authorization,
 * row locks, idempotency and actual inventory writes remain server-owned.
 */
export interface ReceivableRequest {
  id: string;
  storeId: string;
  status: string;
  remainingQuantity: number;
  pendingReceipts: Array<{ id: string; quantity: number }>;
}

export function canConfirmReceipt(
  request: ReceivableRequest | undefined,
  assignedStoreId: string,
  quantity: number,
  retryReceiptId?: string | null,
): boolean {
  if (!request || !assignedStoreId || request.storeId !== assignedStoreId || request.status !== 'OPEN') {
    return false;
  }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return false;
  if (retryReceiptId) {
    // A previously claimed receipt can exceed the *remaining* quantity:
    // pending units are already reserved from that remaining balance.
    return request.pendingReceipts.some((r) => r.id === retryReceiptId && r.quantity === quantity);
  }
  return quantity <= request.remainingQuantity;
}
