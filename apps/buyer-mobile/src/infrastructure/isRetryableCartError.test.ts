import { describe, expect, it } from 'vitest';
import { isRetryableCartError } from './isRetryableCartError';

describe('isRetryableCartError', () => {
  it('classifies common transport and timeout failures as retryable', () => {
    for (const message of [
      'Network request failed',
      'fetch failed',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'request aborted',
    ]) {
      expect(isRetryableCartError(new Error(message))).toBe(true);
    }
  });

  it('classifies retryable HTTP status responses as transient', () => {
    for (const status of [408, 429, 500, 502, 503, 504]) {
      expect(isRetryableCartError(new Error(`HTTP ${status} Service Unavailable`))).toBe(true);
    }
  });

  it('does not retry non-transient HTTP client errors', () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(isRetryableCartError(new Error(`HTTP ${status} Request Failed`))).toBe(false);
    }
  });

  it('does not classify arbitrary errors as network failures', () => {
    expect(isRetryableCartError(new Error('stock cap exceeded'))).toBe(false);
    expect(isRetryableCartError(null)).toBe(false);
    expect(isRetryableCartError(undefined)).toBe(false);
  });
});
