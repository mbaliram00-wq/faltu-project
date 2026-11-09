import { describe, expect, it } from 'vitest';
import { errorCopy, isRetryable, localizedErrorCopy } from './error-copy.js';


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


describe('errorCopy — locale selection and safe fallback', () => {
  it('uses the selected Hindi locale for common dispatch, GPS and COD errors', () => {
    expect(errorCopy('OFFER_TAKEN', undefined, 'hi').title).toBe('दूसरे राइडर ने यह ऑर्डर ले लिया');
    expect(errorCopy('GPS_TIMEOUT', undefined, 'hi').next).toContain('खुली जगह');
    expect(errorCopy('COD_RECEIPT_MISMATCH', undefined, 'hi').title).toBe('COD रसीद का मिलान नहीं हुआ');
    expect(errorCopy('COD_ATTEMPT_STORAGE_UNAVAILABLE', undefined, 'hi').title).toBe('COD रिकवरी डेटा उपलब्ध नहीं है');
  });

  it('does not expose raw server messages for unknown error codes', () => {
    expect(errorCopy('UNRECOGNIZED_PRIVATE_ERROR', 'internal token=secret')).toEqual({
      title: 'Something went wrong',
      safe: 'Nothing was lost.',
      next: 'Retry, or contact support.',
    });
    expect(errorCopy('UNRECOGNIZED_PRIVATE_ERROR', 'internal token=secret', 'hi')).toEqual({
      title: 'कुछ गड़बड़ हो गई',
      safe: 'आपकी जानकारी सुरक्षित है।',
      next: 'फिर कोशिश करें या सहायता टीम से संपर्क करें।',
    });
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
