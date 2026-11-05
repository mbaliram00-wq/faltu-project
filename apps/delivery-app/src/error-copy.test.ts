import { describe, expect, it } from 'vitest';
import { errorCopy, isRetryable, localizedErrorCopy } from './error-copy.js';

describe('errorCopy — pickup handover', () => {
  it('tells the rider to ask store staff for a missing code', () => {
    expect(errorCopy('PICKUP_HANDOVER_REQUIRED')).toMatchObject({
      title: 'Pickup code required',
      next: 'Ask store staff to generate a code, enter all six characters, and retry.',
    });
  });

  it('distinguishes invalid, expired and already-used codes', () => {
    expect(errorCopy('PICKUP_HANDOVER_INVALID').title).toBe('Pickup code does not match');
    expect(errorCopy('PICKUP_HANDOVER_EXPIRED').title).toBe('Pickup code expired');
    expect(errorCopy('PICKUP_HANDOVER_USED').title).toBe('Pickup code already used');
  });

  it('provides Hindi copy for pickup code failures and network blocking', () => {
    expect(errorCopy('PICKUP_HANDOVER_REQUIRED', undefined, 'hi').title).toBe('पिकअप कोड ज़रूरी है');
    expect(errorCopy('PICKUP_NEEDS_NETWORK', undefined, 'hi').title).toBe('पिकअप की स्थिति की पुष्टि नहीं हुई');
    expect(errorCopy('PICKUP_NEEDS_NETWORK').safe).toContain('server may have processed');
  });

  it('offers refresh-only retry for ambiguous network results, not invalid codes', () => {
    expect(isRetryable('PICKUP_HANDOVER_INVALID')).toBe(false);
    expect(isRetryable('PICKUP_NEEDS_NETWORK')).toBe(true);
  });
});

describe('errorCopy — pickup handover', () => {
  it('tells the rider to ask store staff for a missing code', () => {
    expect(errorCopy('PICKUP_HANDOVER_REQUIRED')).toMatchObject({
      title: 'Pickup code required',
      next: 'Ask store staff to generate a code, enter all six characters, and retry.',
    });
  });

  it('distinguishes invalid, expired and already-used codes', () => {
    expect(errorCopy('PICKUP_HANDOVER_INVALID').title).toBe('Pickup code does not match');
    expect(errorCopy('PICKUP_HANDOVER_EXPIRED').title).toBe('Pickup code expired');
    expect(errorCopy('PICKUP_HANDOVER_USED').title).toBe('Pickup code already used');
  });

  it('provides Hindi copy for pickup code failures and ambiguous network results', () => {
    expect(errorCopy('PICKUP_HANDOVER_REQUIRED', undefined, 'hi').title).toBe('पिकअप कोड ज़रूरी है');
    expect(errorCopy('PICKUP_NEEDS_NETWORK', undefined, 'hi').title).toBe('पिकअप की स्थिति की पुष्टि नहीं हुई');
    expect(errorCopy('PICKUP_NEEDS_NETWORK').safe).toContain('server may have processed');
  });

  it('offers refresh-only retry for ambiguous network results, not invalid codes', () => {
    expect(isRetryable('PICKUP_HANDOVER_INVALID')).toBe(false);
    expect(isRetryable('PICKUP_NEEDS_NETWORK')).toBe(true);
  });
});

describe('errorCopy — GPS states', () => {
  it('GPS_DISABLED keeps its dedicated copy', () => {
    expect(errorCopy('GPS_DISABLED')).toMatchObject({ title: 'Turn on GPS' });
  });

  it('GPS_TIMEOUT has rider-facing copy (no timeout existed before)', () => {
    expect(errorCopy('GPS_TIMEOUT')).toMatchObject({ title: 'GPS is slow to lock' });
  });

  it('LOCATION_UNAVAILABLE has its own copy (expo native error)', () => {
    expect(errorCopy('LOCATION_UNAVAILABLE')).toMatchObject({ title: "Can't get a position" });
  });

  it('GPS_TIMEOUT is retryable; GPS_DISABLED is a settings fix, not retryable', () => {
    expect(isRetryable('GPS_TIMEOUT')).toBe(true);
    expect(isRetryable('LOCATION_UNAVAILABLE')).toBe(true);
    expect(isRetryable('GPS_DISABLED')).toBe(false);
  });

  it('COD receipt mismatch keeps the rider from collecting a second time', () => {
    expect(errorCopy('COD_RECEIPT_MISMATCH')).toMatchObject({
      title: 'COD receipt does not match',
      safe: 'The previous collection remains unresolved. No new collection was started.',
    });
  });

  it('unknown codes fall back to generic copy', () => {
    expect(errorCopy(undefined)).toMatchObject({ title: 'Something went wrong' });
  });
});


describe('localizedErrorCopy', () => {
  it('returns Hindi copy for known delivery and GPS errors', () => {
    expect(localizedErrorCopy('COMPLETION_NEEDS_NETWORK', 'hi')).toMatchObject({
      title: 'डिलीवरी पूरी नहीं हुई',
      safe: 'ऑर्डर अभी खुला है — इसे डिलीवर दर्ज नहीं किया गया है।',
    });
    expect(localizedErrorCopy('GPS_TIMEOUT', 'hi').next).toContain('खुली जगह');
  });

  it('keeps English as the default locale', () => {
    expect(localizedErrorCopy('GPS_TIMEOUT').title).toBe('GPS is slow to lock');
  });

  it('does not leak raw server messages for unknown error codes', () => {
    expect(localizedErrorCopy('UNRECOGNIZED_PRIVATE_ERROR', 'hi')).toEqual({
      title: 'कुछ गड़बड़ हो गई',
      safe: 'आपकी जानकारी सुरक्षित है।',
      next: 'फिर कोशिश करें या सहायता टीम से संपर्क करें।',
    });
  });
});
