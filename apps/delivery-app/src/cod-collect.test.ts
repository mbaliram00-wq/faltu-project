import { describe, expect, it } from 'vitest';
import {
  COD_MIN_PAISA,
  codCollectError,
  codRetryOutcome,
  newCodIdempotencyKey,
  parseRupeesToPaisa,
} from './cod-collect.js';

describe('parseRupeesToPaisa', () => {
  it('parses whole rupees', () => {
    expect(parseRupeesToPaisa('250')).toBe(25_000);
  });

  it('parses one and two decimal places', () => {
    expect(parseRupeesToPaisa('249.5')).toBe(24_950);
    expect(parseRupeesToPaisa('249.05')).toBe(24_905);
  });

  it('tolerates currency symbol, separators and spaces', () => {
    expect(parseRupeesToPaisa('₹1,249.50')).toBe(124_950);
    expect(parseRupeesToPaisa(' 12 ')).toBe(1_200);
  });

  it('rejects junk, negatives and sub-paisa precision', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e3', '12.']) {
      expect(parseRupeesToPaisa(bad)).toBeNull();
    }
  });
});

describe('codCollectError', () => {
  it('accepts any amount up to the outstanding balance', () => {
    expect(codCollectError(1, 25_000)).toBeNull();
    expect(codCollectError(24_999, 25_000)).toBeNull();
    expect(codCollectError(25_000, 25_000)).toBeNull();
  });

  it('refuses more than outstanding — the client cannot over-settle', () => {
    expect(codCollectError(25_001, 25_000)).toMatch(/Only ₹250 is outstanding/);
  });

  it('refuses zero/negative and unparseable input', () => {
    expect(codCollectError(0, 25_000)).not.toBeNull();
    expect(codCollectError(-100, 25_000)).not.toBeNull();
    expect(codCollectError(null, 25_000)).toMatch(/Enter an amount/);
    expect(COD_MIN_PAISA).toBe(1);
  });
});

describe('codRetryOutcome — a timed-out collection must never be recorded twice', () => {
  it('reports LANDED when the server total grew', () => {
    expect(codRetryOutcome(0, 10_000)).toBe('LANDED');
    expect(codRetryOutcome(10_000, 20_000)).toBe('LANDED');
  });

  it('reports RETRY_SAFE when the total is unchanged', () => {
    expect(codRetryOutcome(10_000, 10_000)).toBe('RETRY_SAFE');
    expect(codRetryOutcome(0, 0)).toBe('RETRY_SAFE');
  });

  it('reports UNKNOWN when the reconcile read also failed', () => {
    expect(codRetryOutcome(10_000, null)).toBe('UNKNOWN');
  });
});

describe('newCodIdempotencyKey — retry-safe key per collection attempt', () => {
  it('matches the server key contract', () => {
    expect(newCodIdempotencyKey(1_700_000_000_000, 0.5)).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(newCodIdempotencyKey(1, 0)).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(newCodIdempotencyKey(Number.MAX_SAFE_INTEGER, 0.999_999)).toMatch(
      /^[A-Za-z0-9._:-]{8,128}$/,
    );
  });

  it('is stable for the same inputs (retry reuses the key) and differs otherwise', () => {
    expect(newCodIdempotencyKey(1_700_000_000_000, 0.25)).toBe(
      newCodIdempotencyKey(1_700_000_000_000, 0.25),
    );
    expect(newCodIdempotencyKey(1_700_000_000_000, 0.25)).not.toBe(
      newCodIdempotencyKey(1_700_000_000_001, 0.25),
    );
    expect(newCodIdempotencyKey(1_700_000_000_000, 0.25)).not.toBe(
      newCodIdempotencyKey(1_700_000_000_000, 0.26),
    );
  });
});
