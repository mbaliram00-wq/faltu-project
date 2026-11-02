/**
 * Error copy contract: WHAT happened + WHAT remains safe + WHAT to do next.
 * Never a bare "Something went wrong."
 */
export interface ErrorCopy {
  title: string;
  safe: string;
  next: string;
}

const COPY: Record<string, ErrorCopy> = {
  COD_ATTEMPT_STORAGE_UNAVAILABLE: {
    title: 'COD recovery storage unavailable',
    safe: 'No collection request was sent.',
    next: 'Restore secure device storage before recording COD.',
  },
  COD_ATTEMPT_STORAGE_CORRUPT: {
    title: 'COD recovery data needs reconciliation',
    safe: 'A previous collection may still be unresolved.',
    next: 'Do not collect COD again until operations checks the order.',
  },
  COD_RECEIPT_MISMATCH: {
    title: 'COD receipt does not match',
    safe: 'The previous collection remains unresolved. No new collection was started.',
    next: 'Do not collect again. Ask operations to reconcile the saved attempt.',
  },
  OFFER_EXPIRED: {
    title: 'Offer expired',
    safe: 'You were not penalised for this one.',
    next: 'Wait for the next offer.',
  },
  OFFER_NOT_OPEN: {
    title: 'Offer already taken',
    safe: 'Your queue is unchanged.',
    next: 'Return to offers.',
  },
  OFFER_TAKEN: {
    title: 'Another rider took it',
    safe: 'You were not penalised — the offer is gone, not declined by you.',
    next: 'Wait for the next offer.',
  },
  OFFER_DECLINED: {
    title: 'Offer declined',
    safe: 'Your queue is unchanged.',
    next: 'New offers appear automatically.',
  },
  ORDER_TRANSITION_FAILED: {
    title: 'Update not confirmed',
    safe: 'Your last confirmed step is still saved.',
    next: 'Retry the action.',
  },
  /**
   * Completion is never queued offline: the server must confirm DELIVERED
   * before the rider is told the delivery is done.
   */
  COMPLETION_NEEDS_NETWORK: {
    title: 'Delivery not completed',
    safe: 'The order is still open — nothing was marked delivered.',
    next: 'Move to signal and tap the completion step again.',
  },
  RATE_LIMITED: {
    title: 'Too many updates',
    safe: 'Nothing was lost.',
    next: 'Wait a few seconds, then retry.',
  },
  UNAUTHORIZED: {
    title: 'Session expired',
    safe: 'Your delivery is still assigned to you.',
    next: 'Sign in again.',
  },
  FORBIDDEN: {
    title: 'Not allowed',
    safe: 'The order was not changed.',
    next: 'Contact support if this is wrong.',
  },
  NOT_FOUND: {
    title: 'Not found',
    safe: 'Nothing was changed.',
    next: 'Refresh and try again.',
  },
  VALIDATION_ERROR: {
    title: 'Check your input',
    safe: 'Nothing was changed.',
    next: 'Fix the highlighted field.',
  },
  NETWORK: {
    title: 'No connection',
    safe: 'Your current delivery is still on this device.',
    next: 'Retry when back online.',
  },
  LOCATION_PERMISSION: {
    title: 'Location permission needed',
    safe: 'You are still offline — dispatch cannot see you.',
    next: 'Allow location access, then try again.',
  },
  GPS_DISABLED: {
    title: 'Turn on GPS',
    safe: 'You are still offline — dispatch cannot see you.',
    next: 'Enable device location, then try again.',
  },
  /** getCurrentPositionAsync has no built-in timeout; the app caps it (GPS_FIX_TIMEOUT_MS). */
  GPS_TIMEOUT: {
    title: 'GPS is slow to lock',
    safe: 'Nothing was sent yet.',
    next: 'Move under open sky and retry.',
  },
  /** The OS is up but has no position for us right now (expo native error). */
  LOCATION_UNAVAILABLE: {
    title: "Can't get a position",
    safe: 'Nothing was sent yet.',
    next: 'Turn on device location, step outside, and retry.',
  },
};

const GENERIC: ErrorCopy = {
  title: 'Something went wrong',
  safe: 'Nothing was lost.',
  next: 'Retry, or contact support.',
};

const RETRYABLE = new Set([
  'ORDER_TRANSITION_FAILED',
  'RATE_LIMITED',
  'NETWORK',
  'GPS_TIMEOUT',
  'LOCATION_UNAVAILABLE',
]);

export function errorCopy(code: string | undefined, message?: string): ErrorCopy {
  const key = (code ?? '').toUpperCase();
  const found = COPY[key];
  if (found) return found;
  if (message) return { ...GENERIC, title: message };
  return GENERIC;
}

export function isRetryable(code: string | undefined): boolean {
  return RETRYABLE.has((code ?? '').toUpperCase());
}
