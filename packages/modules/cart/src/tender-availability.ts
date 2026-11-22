import { conflict } from '@faltu/utils/error';

/**
 * Orders must not be created or stock reserved for an unavailable prepaid PSP.
 * Checkout defaults to PREPAID in the legacy wire contract, so omission must
 * also fail closed. COD does not require an online payment provider.
 */
export function assertTenderAvailable(
  paymentMethod: 'PREPAID' | 'COD' | undefined,
  prepaidCheckoutEnabled: boolean,
): void {
  if ((paymentMethod ?? 'PREPAID') === 'PREPAID' && !prepaidCheckoutEnabled) {
    throw conflict('Online payments are temporarily unavailable; choose Cash on Delivery', {
      code: 'ONLINE_PAYMENT_UNAVAILABLE',
    });
  }
}
