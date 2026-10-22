import { describe, it, expect } from 'vitest';
import { renderCaseTimeline, timelineLabel, timelineKind } from './case-timeline.js';
import type { SupportTimelineEntry } from '@faltu/api-client';

const ORDER_EVENT: SupportTimelineEntry = {
  at: '2026-10-22T10:00:00.000Z',
  kind: 'order',
  label: 'STORE_ACCEPTED',
  actorId: 'partner-1',
};

const CASE_MESSAGE: SupportTimelineEntry = {
  at: '2026-10-22T10:05:00.000Z',
  kind: 'case',
  label: 'buyer',
  note: 'Where is my order?',
};

describe('case timeline (Stage 1 W7)', () => {
  it('renders nothing for an empty timeline', () => {
    expect(renderCaseTimeline([])).toBe('');
  });

  it('marks an order event as an order event, not a message', () => {
    const html = renderCaseTimeline([ORDER_EVENT]);
    expect(html).toContain('STORE_ACCEPTED');
    expect(html).toContain('order event');
    expect(html).not.toContain('message');
  });

  it('marks a message as a message and shows its body', () => {
    const html = renderCaseTimeline([CASE_MESSAGE]);
    expect(html).toContain('message');
    expect(html).toContain('Where is my order?');
    expect(html).not.toContain('order event');
  });

  it('keeps the two kinds distinguishable in one list', () => {
    const html = renderCaseTimeline([ORDER_EVENT, CASE_MESSAGE]);
    expect(html).toContain('order event');
    expect(html).toContain('message');
    expect(html.indexOf('STORE_ACCEPTED')).toBeLessThan(html.indexOf('Where is my order?'));
  });

  it('escapes the note (a buyer message is untrusted text)', () => {
    const html = renderCaseTimeline([
      { ...CASE_MESSAGE, note: '<script>alert(1)</script>' },
    ]);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('exposes the label and kind helpers', () => {
    expect(timelineLabel(ORDER_EVENT)).toBe('STORE_ACCEPTED');
    expect(timelineKind(ORDER_EVENT)).toBe('order event');
    expect(timelineKind(CASE_MESSAGE)).toBe('message');
  });
});
