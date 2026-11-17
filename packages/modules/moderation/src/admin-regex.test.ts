import { describe, expect, it } from 'vitest';
import {
  ADMIN_REGEX_WORKER_TIMEOUT_MS,
  MAX_ADMIN_REGEX_PATTERNS_PER_PASS,
  MAX_ADMIN_REGEX_PATTERN_LENGTH,
  evaluateAdminRegexes,
  isAdminRegexPatternValid,
} from './admin-regex.js';

describe('administrator regex worker guard', () => {
  it('matches supported patterns and validates them in the worker', async () => {
    const result = await evaluateAdminRegexes(
      [{ pattern: 'lose\\s+weight\\s+fast' }, { pattern: 'vape' }],
      'LOSE weight FAST with our product',
    );

    expect(result).toEqual({ status: 'ok', matched: [0], invalid: [] });
    await expect(isAdminRegexPatternValid('^123$')).resolves.toBe(true);
  });

  it('returns invalid legacy patterns without evaluating them on the main thread', async () => {
    const result = await evaluateAdminRegexes(
      [{ pattern: '(' }, { pattern: 'x'.repeat(MAX_ADMIN_REGEX_PATTERN_LENGTH + 1) }],
      'plain text',
    );

    expect(result).toEqual({ status: 'ok', matched: [], invalid: [0, 1] });
    await expect(isAdminRegexPatternValid('(')).resolves.toBe(false);
    await expect(isAdminRegexPatternValid('x'.repeat(MAX_ADMIN_REGEX_PATTERN_LENGTH + 1))).resolves.toBe(false);
  });

  it('bounds a catastrophic near-match and keeps the main event loop responsive', async () => {
    let eventLoopTicked = false;
    const timer = setTimeout(() => {
      eventLoopTicked = true;
    }, 10);
    const evilInput = `${'a'.repeat(9_999)}!`;
    const startedAt = Date.now();

    const result = await evaluateAdminRegexes([{ pattern: '^(a+)+$' }], evilInput);
    clearTimeout(timer);

    expect(result.status).toBe('timeout');
    expect(Date.now() - startedAt).toBeLessThan(ADMIN_REGEX_WORKER_TIMEOUT_MS + 1_000);
    expect(eventLoopTicked).toBe(true);
  }, 3_000);

  it('fails closed when a pass exceeds the configured pattern budget', async () => {
    const patterns = Array.from(
      { length: MAX_ADMIN_REGEX_PATTERNS_PER_PASS + 1 },
      (_, index) => ({ pattern: `pattern_${index}` }),
    );

    await expect(evaluateAdminRegexes(patterns, 'text')).resolves.toEqual({
      status: 'pattern_limit',
    });
  });

  it('queues a bounded burst, drains admitted work, and rejects beyond the queue cap', async () => {
    const events: string[] = [];
    const observe = (metric: { event: string }) => events.push(metric.event);
    const work = Array.from({ length: 13 }, () =>
      evaluateAdminRegexes([{ pattern: 'simple' }], 'simple text', observe),
    );
    const results = await Promise.all(work);

    expect(results.filter((result) => result.status === 'overloaded')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'ok')).toHaveLength(12);
    expect(events).toContain('worker_queued');
    expect(events).toContain('queue_admitted');
    expect(events).toContain('capacity_rejected');
    expect(events).toContain('slot_released');
  }, 5_000);
});
