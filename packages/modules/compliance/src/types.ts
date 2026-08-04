/** Compliance Service (:3034) — gig worker welfare fee accrual + filing. */

export type VehicleClass = '2W' | '3W' | '4W';

export interface WelfareSummary {
  state: string;
  quarter: string;
  rides2W: number;
  rides3W: number;
  rides4W: number;
  feePaisa: number;
  filing: {
    deposited: boolean;
    depositDate: string | null;
    receiptUrl: string | null;
  } | null;
}

export interface WelfareAccrualRow {
  id: string;
  orderId: string;
  riderId: string;
  state: string;
  quarter: string;
  vehicleClass: VehicleClass;
  feePaisa: number;
  createdAt: string;
}

export interface WelfareFilingRow {
  id: string;
  state: string;
  quarter: string;
  deposited: boolean;
  depositDate: string | null;
  receiptUrl: string | null;
  createdAt: string;
  updatedAt: string;
}
