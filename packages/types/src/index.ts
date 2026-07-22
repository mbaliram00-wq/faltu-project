export type UUID = string;
export type Timestamp = string;
export type Email = string;
export type Phone = string;

export type Paisa = number;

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
  | 'FAILED_DELIVERY'
  | 'RE_ATTEMPT'
  | 'RETURNED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'SETTLEMENT_PENDING'
  | 'SETTLED';
