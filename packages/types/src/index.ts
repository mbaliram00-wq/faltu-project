export type UUID = string;
export type Timestamp = string;
export type Email = string;
export type Phone = string;

export type { Paisa } from './paisa.js';
export { fromRupees, toRupees, format } from './paisa.js';

export type OrderStatus =
  | 'CREATED'
  | 'PENDING_PAYMENT'
  | 'PAYMENT_CONFIRMED'
  | 'STORE_ACCEPTED'
  | 'PICKING'
  | 'PACKED'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'RETURN_REQUESTED'
  | 'FAILED_DELIVERY'
  | 'RE_ATTEMPT'
  | 'RETURNED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'SETTLEMENT_PENDING'
  | 'SETTLED';
