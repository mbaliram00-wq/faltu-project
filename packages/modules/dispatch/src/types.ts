export interface DispatchAssignment {
  id: string;
  orderId: string;
  riderId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface DispatchOffer {
  id: string;
  orderId: string;
  riderId: string;
  status: string;
  /** Delivery Matching RiderScore at offer time (null for pre-matching rows). */
  score?: number | null;
  /** Raw factor values behind the score (JSONB assignment log). */
  factors?: unknown;
  expiresAt: string;
  createdAt: string;
}

export interface QueueOrder {
  id: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  buyerId: string;
  assignment: DispatchAssignment | null;
}
