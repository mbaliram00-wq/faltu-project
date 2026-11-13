import type { Prisma } from '@faltu/db';

export type PayoutSettlementStatus =
  | 'CALCULATING'
  | 'READY'
  | 'PAYOUT_CREATED'
  | 'FAILED';

export type PayoutStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REVERSED';

export type PayoutClawbackStatus =
  | 'PENDING'
  | 'APPLIED'
  | 'WAIVED';

export type PayoutClawbackReason =
  | 'FRAUD_DELIVERY'
  | 'COLLUSION'
  | 'FAKE_ORDERS'
  | 'OTHER';

export interface PayoutSettlement {
  id: string;
  payeeId: string;
  payeeType: 'rider' | 'partner';
  week: string;
  grossPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: PayoutSettlementStatus;
  orderIds: string[] | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Safe operations projection for stale READY settlements; excludes payee IDs, order IDs and payout details. */
export interface StalePayoutSettlement {
  id: string;
  payeeType: 'rider' | 'partner';
  week: string;
  grossPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: 'READY';
  readiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PayoutSettlementPayoutSummary {
  id: string;
  amountPaisa: number;
  method: string;
  status: PayoutStatus;
  gatewayPayoutId: string | null;
  createdAt: Date;
  processedAt: Date | null;
}

export interface PayoutSettlementStatement extends PayoutSettlement {
  /** null when the legacy JSON order list is missing or malformed. */
  orderCount: number | null;
  payout: PayoutSettlementPayoutSummary | null;
}

export interface Payout {
  id: string;
  payeeId: string;
  payeeType: 'rider' | 'partner';
  settlementId: string | null;
  gatewayPayoutId: string | null;
  amountPaisa: number;
  method: string;
  accountSnapshot: Prisma.InputJsonValue | null;
  status: PayoutStatus;
  idempotencyKey: string;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  processedAt: Date | null;
}

export interface PayoutClawback {
  id: string;
  payoutId: string;
  amountPaisa: number;
  reason: PayoutClawbackReason;
  status: PayoutClawbackStatus;
  demandNoticeRef: string | null;
  appliedToPayoutId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PayoutSettlementCreateInput {
  payeeId: string;
  payeeType: 'rider' | 'partner';
  week: string;
  grossPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  orderIds: string[];
}

export interface PayoutCreateInput {
  payeeId?: string;
  payeeType?: 'rider' | 'partner';
  settlementId?: string;
  amountPaisa: number;
  method: string;
  accountSnapshot: Prisma.InputJsonValue;
  idempotencyKey: string;
}

export interface PayoutClawbackCreateInput {
  payoutId: string;
  amountPaisa: number;
  reason: PayoutClawbackReason;
  /** Required for clawbacks > Rs 10,000 (demand/legal notice). */
  demandNoticeRef?: string;
}

export interface FinancialSettlementCreateInput {
  reportDate: string;
  provider: string;
  pspBatchId: string;
  pspGrossPaisa: number;
  pspFeesPaisa: number;
  pspNetPaisa: number;
  rawReport: Prisma.InputJsonValue;
}

/** Per-transaction reconciliation detail (PSP line items vs internal payments). */
export interface FinancialDiscrepancies extends Prisma.InputJsonObject {
  internalCount: number;
  pspCount: number;
  /** Internal CONFIRMED payments with no matching PSP line. */
  unmatchedInternal: string[];
  /** PSP lines with no matching internal payment. */
  unmatchedPsp: string[];
}