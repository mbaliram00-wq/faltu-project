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
  CLIENT_UPGRADE_REQUIRED: {
    title: 'Update the rider app',
    safe: 'You are not shown as online. No orders will be offered.',
    next: 'Install the latest Faltu Rider build, then go online again.',
  },
  DELIVERY_UPI_UNAVAILABLE: { title: 'Doorstep UPI is not enabled', safe: 'An unresolved transfer is not proof of settlement.', next: 'Contact operations before collecting again. Use cash only if no transfer occurred.' },
  COD_ATTEMPT_PENDING: { title: 'Previous collection unresolved', safe: 'No new collection was recorded.', next: 'Use Recover previous collection; do not ask the customer to pay again.' },
  COD_COLLECTION_INVALID: { title: 'Collection amount or method invalid', safe: 'No collection request was sent.', next: 'Refresh the outstanding amount and choose the actual tender.' },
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

export function errorCopy(code: string | undefined, _message?: string, locale: ErrorCopyLocale = 'en'): ErrorCopy {
  const key = (code ?? '').toUpperCase();
  const pickupCopy = PICKUP_HANDOVER_COPY[key];
  if (pickupCopy) return pickupCopy[locale];
  if (locale === 'hi') return HI_COPY[key] ?? GENERIC_HI;
  return COPY[key] ?? GENERIC;
}


const HI_COPY: Record<string, ErrorCopy> = {
  CLIENT_UPGRADE_REQUIRED: {
    title: 'राइडर ऐप अपडेट करें',
    safe: 'आप ऑनलाइन नहीं दिख रहे। कोई ऑर्डर नहीं मिलेगा।',
    next: 'नया Faltu Rider ऐप इंस्टॉल करें, फिर दोबारा ऑनलाइन जाएँ।',
  },
  DELIVERY_UPI_UNAVAILABLE: { title: 'डिलीवरी पर UPI अभी उपलब्ध नहीं है', safe: 'अपुष्ट ट्रांसफर भुगतान का प्रमाण नहीं है।', next: 'दोबारा भुगतान लेने से पहले ऑपरेशंस से संपर्क करें। ट्रांसफर न होने पर ही नकद लें।' },
  COD_ATTEMPT_PENDING: { title: 'पिछला भुगतान रिकॉर्ड अपुष्ट है', safe: 'नया भुगतान दर्ज नहीं किया गया।', next: 'पिछला भुगतान रिकॉर्ड जाँचें; ग्राहक से दोबारा भुगतान न लें।' },
  COD_COLLECTION_INVALID: { title: 'भुगतान राशि या तरीका गलत है', safe: 'भुगतान का अनुरोध नहीं भेजा गया।', next: 'बकाया राशि फिर जाँचें और वास्तविक भुगतान का तरीका चुनें।' },
  COD_ATTEMPT_STORAGE_UNAVAILABLE: { title: 'COD रिकवरी डेटा उपलब्ध नहीं है', safe: 'नकदी वसूली का कोई नया अनुरोध नहीं भेजा गया।', next: 'COD दर्ज करने से पहले सुरक्षित डिवाइस स्टोरेज ठीक करें।' },
  COD_ATTEMPT_STORAGE_CORRUPT: { title: 'COD रिकवरी डेटा की जाँच ज़रूरी है', safe: 'पहली नकदी वसूली की स्थिति अभी स्पष्ट नहीं है।', next: 'ऑपरेशंस से मिलान कराए बिना दोबारा नकदी दर्ज न करें।' },
  COD_RECEIPT_MISMATCH: { title: 'COD रसीद का मिलान नहीं हुआ', safe: 'पहली वसूली का परिणाम अभी स्पष्ट नहीं है। नया अनुरोध नहीं भेजा गया।', next: 'दोबारा नकदी न लें। सेव किए गए प्रयास का मिलान ऑपरेशंस से कराएँ।' },
  OFFER_EXPIRED: { title: 'ऑफ़र की समय-सीमा समाप्त हो गई', safe: 'इससे आपको कोई नुकसान नहीं हुआ।', next: 'अगले ऑफ़र का इंतज़ार करें।' },
  OFFER_NOT_OPEN: { title: 'यह ऑफ़र पहले ही लिया जा चुका है', safe: 'आपकी डिलीवरी कतार में कोई बदलाव नहीं हुआ।', next: 'ऑफ़र सूची में वापस जाएँ।' },
  OFFER_TAKEN: { title: 'दूसरे राइडर ने यह ऑर्डर ले लिया', safe: 'आपको कोई नुकसान नहीं हुआ — आपने इसे अस्वीकार नहीं किया है।', next: 'अगले ऑफ़र का इंतज़ार करें।' },
  OFFER_DECLINED: { title: 'ऑफ़र अस्वीकार किया गया', safe: 'आपकी डिलीवरी कतार में कोई बदलाव नहीं हुआ।', next: 'नए ऑफ़र अपने-आप दिखेंगे।' },
  ORDER_TRANSITION_FAILED: { title: 'अपडेट की पुष्टि नहीं हुई', safe: 'आपका पिछला पक्का चरण सुरक्षित है।', next: 'यह कार्रवाई फिर से करें।' },
  COMPLETION_NEEDS_NETWORK: { title: 'डिलीवरी पूरी नहीं हुई', safe: 'ऑर्डर अभी खुला है — इसे डिलीवर दर्ज नहीं किया गया है।', next: 'नेटवर्क मिलने पर पूरा करने का चरण फिर दबाएँ।' },
  RATE_LIMITED: { title: 'बहुत ज़्यादा अपडेट', safe: 'कोई जानकारी नहीं खोई है।', next: 'कुछ सेकंड रुककर फिर कोशिश करें।' },
  UNAUTHORIZED: { title: 'सत्र समाप्त हो गया', safe: 'डिलीवरी अभी भी आपको ही सौंपी गई है।', next: 'दोबारा साइन इन करें।' },
  FORBIDDEN: { title: 'इसकी अनुमति नहीं है', safe: 'ऑर्डर में कोई बदलाव नहीं हुआ।', next: 'गलत लगने पर सहायता टीम से संपर्क करें।' },
  NOT_FOUND: { title: 'नहीं मिला', safe: 'कोई बदलाव नहीं हुआ।', next: 'रिफ़्रेश करके फिर कोशिश करें।' },
  VALIDATION_ERROR: { title: 'अपनी जानकारी जाँचें', safe: 'कोई बदलाव नहीं हुआ।', next: 'दिखाई गई गलती ठीक करें।' },
  NETWORK: { title: 'नेटवर्क नहीं है', safe: 'आपकी मौजूदा डिलीवरी इस डिवाइस पर सुरक्षित दिख रही है।', next: 'ऑनलाइन आने पर फिर कोशिश करें।' },
  LOCATION_PERMISSION: { title: 'लोकेशन की अनुमति चाहिए', safe: 'आप अभी ऑफ़लाइन हैं — डिस्पैच आपकी लोकेशन नहीं देख सकता।', next: 'लोकेशन की अनुमति दें और फिर कोशिश करें।' },
  GPS_DISABLED: { title: 'GPS चालू करें', safe: 'आप अभी ऑफ़लाइन हैं — डिस्पैच आपकी लोकेशन नहीं देख सकता।', next: 'फ़ोन की लोकेशन चालू करके फिर कोशिश करें।' },
  GPS_TIMEOUT: { title: 'GPS सिग्नल मिलने में देर हो रही है', safe: 'अभी कोई लोकेशन नहीं भेजी गई है।', next: 'खुली जगह पर जाकर फिर कोशिश करें।' },
  LOCATION_UNAVAILABLE: { title: 'लोकेशन नहीं मिल रही', safe: 'अभी कोई लोकेशन नहीं भेजी गई है।', next: 'फ़ोन की लोकेशन चालू करें, बाहर जाएँ और फिर कोशिश करें।' },
};

const GENERIC_HI: ErrorCopy = {
  title: 'कुछ गड़बड़ हो गई',
  safe: 'आपकी जानकारी सुरक्षित है।',
  next: 'फिर कोशिश करें या सहायता टीम से संपर्क करें।',
};

/** Resolve safe, reviewed rider-facing error copy for the selected UI language. */
export function localizedErrorCopy(code: string | undefined, locale: ErrorCopyLocale = 'en'): ErrorCopy {
  return errorCopy(code, undefined, locale);
}

export function isRetryable(code: string | undefined): boolean {
  return RETRYABLE.has((code ?? '').toUpperCase());
}
