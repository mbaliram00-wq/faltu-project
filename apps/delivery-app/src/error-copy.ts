/**
 * Error copy contract: WHAT happened + WHAT remains safe + WHAT to do next.
 * Never a bare "Something went wrong."
 */
export interface ErrorCopy {
  title: string;
  safe: string;
  next: string;
}

export type ErrorCopyLocale = 'en' | 'hi';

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

const PICKUP_HANDOVER_COPY: Record<string, Record<'en' | 'hi', ErrorCopy>> = {
  PICKUP_HANDOVER_REQUIRED: {
    en: {
      title: 'Pickup code required',
      safe: 'The order is still assigned to you. Pickup was not confirmed.',
      next: 'Ask store staff to generate a code, enter all six characters, and retry.',
    },
    hi: {
      title: 'पिकअप कोड ज़रूरी है',
      safe: 'ऑर्डर अभी भी आपको असाइन है। पिकअप की पुष्टि नहीं हुई।',
      next: 'स्टोर स्टाफ से कोड बनवाएँ, सभी छह अक्षर डालें और फिर कोशिश करें।',
    },
  },
  PICKUP_HANDOVER_INVALID: {
    en: {
      title: 'Pickup code does not match',
      safe: 'Pickup was not confirmed.',
      next: 'Check the six-character code with store staff and try again.',
    },
    hi: {
      title: 'पिकअप कोड सही नहीं है',
      safe: 'पिकअप की पुष्टि नहीं हुई।',
      next: 'स्टोर स्टाफ से छह अक्षरों वाला कोड जाँचें और फिर डालें।',
    },
  },
  PICKUP_HANDOVER_EXPIRED: {
    en: {
      title: 'Pickup code expired',
      safe: 'The expired code was not accepted.',
      next: 'Ask store staff to generate a fresh code, then retry.',
    },
    hi: {
      title: 'पिकअप कोड की अवधि समाप्त',
      safe: 'पुराना कोड स्वीकार नहीं हुआ।',
      next: 'स्टोर स्टाफ से नया कोड बनवाएँ और फिर कोशिश करें।',
    },
  },
  PICKUP_HANDOVER_USED: {
    en: {
      title: 'Pickup code already used',
      safe: 'This code can only be redeemed once.',
      next: 'Ask store staff to check the order and issue a fresh code if pickup is still pending.',
    },
    hi: {
      title: 'पिकअप कोड पहले इस्तेमाल हो चुका है',
      safe: 'इस कोड का इस्तेमाल केवल एक बार हो सकता है।',
      next: 'स्टोर स्टाफ से ऑर्डर जाँचने और ज़रूरत हो तो नया कोड जारी करने को कहें।',
    },
  },
  PICKUP_NEEDS_NETWORK: {
    en: {
      title: 'Pickup status not confirmed',
      safe: 'The last response was lost. The server may have processed the pickup request.',
      next: 'Reconnect and refresh before retrying. Keep the code; ask store staff for a fresh one only if the order is still assigned and the code has expired.',
    },
    hi: {
      title: 'पिकअप की स्थिति की पुष्टि नहीं हुई',
      safe: 'आख़िरी जवाब नहीं मिला। सर्वर ने पिकअप अनुरोध पूरा किया हो सकता है।',
      next: 'दोबारा कोशिश करने से पहले इंटरनेट जोड़कर रिफ्रेश करें। ऑर्डर अभी भी असाइन हो और कोड की अवधि समाप्त हो तभी नया कोड लें।',
    },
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
  // Retry here is a server refresh, never a replay of the one-use pickup POST.
  'PICKUP_NEEDS_NETWORK',
]);

export function errorCopy(code: string | undefined, message?: string, locale: 'en' | 'hi' = 'en'): ErrorCopy {
  const key = (code ?? '').toUpperCase();
  const pickupCopy = PICKUP_HANDOVER_COPY[key];
  if (pickupCopy) return pickupCopy[locale];
  const found = COPY[key];
  if (found) return found;
  if (message) return { ...GENERIC, title: message };
  return GENERIC;
}

export function isRetryable(code: string | undefined): boolean {
  return RETRYABLE.has((code ?? '').toUpperCase());
}
