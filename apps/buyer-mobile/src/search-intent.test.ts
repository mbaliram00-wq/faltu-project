import { describe, it, expect } from 'vitest';
import { parseSearchIntent, intentSummary } from './search-intent';

describe('parseSearchIntent', () => {
  it('extracts budget', () => {
    expect(parseSearchIntent('dinner under 300').budgetPaisa).toBe(30000);
  });
});
