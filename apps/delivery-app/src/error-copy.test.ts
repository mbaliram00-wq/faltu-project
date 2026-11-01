import { describe, expect, it } from 'vitest';
import { errorCopy, isRetryable } from './error-copy.js';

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
