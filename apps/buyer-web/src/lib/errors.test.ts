// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { friendlyError } from './errors';

describe('friendlyError', () => {
  it('maps network errors', () => {
    expect(friendlyError(new Error('Failed to fetch'))).toMatch(/connection/i);
  });
  it('maps 401', () => {
    expect(friendlyError(new Error('401 unauthorized'))).toMatch(/session/i);
  });
  it('maps 403', () => {
    expect(friendlyError(new Error('403 forbidden'))).toBe('Access denied');
  });
  it('maps 404', () => {
    expect(friendlyError(new Error('404 not found'))).toMatch(/not found/i);
  });
  it('maps 429', () => {
    expect(friendlyError(new Error('429 too many'))).toMatch(/too many/i);
  });
  it('maps 500', () => {
    expect(friendlyError(new Error('500 internal server error'))).toMatch(/server/i);
  });
  it('maps timeout', () => {
    expect(friendlyError(new Error('request timeout'))).toMatch(/timed out/i);
  });
  it('truncates long unknown messages', () => {
    const long = 'a'.repeat(100);
    expect(friendlyError(new Error(long)).length).toBeLessThanOrEqual(80);
  });
  it('passes through short messages', () => {
    expect(friendlyError(new Error('custom msg'))).toBe('custom msg');
  });
});
