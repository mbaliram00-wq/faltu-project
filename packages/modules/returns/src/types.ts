/** Returns module — post-delivery return requests (evidence + inspection + resolution). */

export const RETURN_REASON_CODES = [
  'DAMAGED',
  'EXPIRED',
  'WRONG_ITEM',
  'UNDERWEIGHT',
  'MISSING',
  'QUALITY',
  'OTHER',
] as const;

export type ReturnReasonCode = (typeof RETURN_REASON_CODES)[number];

export const RETURN_RESOLUTION_TYPES = [
  'REFUND',
  'REPLACEMENT',
  'COUPON',
  'REJECTED',
] as const;

export type ReturnResolutionType = (typeof RETURN_RESOLUTION_TYPES)[number];

export const RETURN_STATUSES = ['PENDING', 'CANCELLED', 'RESOLVED'] as const;

export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export interface ReturnRequest {
  id: string;
  orderId: string;
  buyerId: string;
  reasonCode: ReturnReasonCode;
  description: string | null;
  evidenceUrls: string[];
  /** Partial-line return: OrderItem ids being returned (empty = whole order). */
  orderItemIds: string[];
  status: ReturnStatus;
  verified: boolean | null;
  inspectorNotes: string | null;
  fssaiFlag: boolean;
  resolutionType: ReturnResolutionType | null;
  resolutionAmountPaisa: number | null;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}
