import { describe, it, expect } from 'vitest';
import { parseSearchIntent, intentSummary } from './search-intent.js';

describe('parseSearchIntent', () => {
  it('extracts budget', () => {
    expect(parseSearchIntent('dinner under 300').budgetPaisa).toBe(30000);
  });
  it('extracts budget with rupee symbol', () => {
    expect(parseSearchIntent('snacks under ₹500').budgetPaisa).toBe(50000);
  });
  it('extracts people count', () => {
    expect(parseSearchIntent('breakfast for 4 people').people).toBe(4);
  });
  it('extracts meal time', () => {
    expect(parseSearchIntent('healthy dinner').mealTime).toBe('dinner');
    expect(parseSearchIntent('late night food').mealTime).toBe('late-night');
    expect(parseSearchIntent('brunch ideas').mealTime).toBe('breakfast');
  });
  it('extracts diet tags', () => {
    const r = parseSearchIntent('high protein lunch');
    expect(r.diets).toContain('high-protein');
  });
  it('handles multiple intents', () => {
    const r = parseSearchIntent('healthy dinner under 300 for 2');
    expect(r.mealTime).toBe('dinner');
    expect(r.budgetPaisa).toBe(30000);
    expect(r.people).toBe(2);
  });
  it('keeps free text remainder', () => {
    const r = parseSearchIntent('spicy paneer under 250');
    expect(r.text).toBe('spicy paneer');
    expect(r.budgetPaisa).toBe(25000);
  });
  it('returns empty intent for plain query', () => {
    const r = parseSearchIntent('milk');
    expect(r.text).toBe('milk');
    expect(r.budgetPaisa).toBeNull();
    expect(r.diets).toHaveLength(0);
  });
});

describe('intentSummary', () => {
  it('builds human label', () => {
    const r = parseSearchIntent('dinner under 300 for 2');
    expect(intentSummary(r)).toMatch(/dinner/);
    expect(intentSummary(r)).toMatch(/₹300/);
    expect(intentSummary(r)).toMatch(/2/);
  });
  it('falls back to plain text', () => {
    expect(intentSummary(parseSearchIntent('milk'))).toBe('"milk"');
  });
  it('handles empty', () => {
    expect(intentSummary(parseSearchIntent(''))).toBe('Type to search');
  });
});
