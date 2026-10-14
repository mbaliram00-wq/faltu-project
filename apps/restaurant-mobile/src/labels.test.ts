import { describe, expect, it } from 'vitest';
import {
  bucketOf,
  canCancel,
  delayTag,
  intakeAction,
  parsePaisaInput,
  pickPriority,
  primaryCta,
  stockLabel,
  stockLevel,
  storeStatusLabel,
} from './labels.js';

describe('bucketOf', () => {
  it('maps real order states to display buckets', () => {
    expect(bucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
    expect(bucketOf('STORE_ACCEPTED')).toBe('ACCEPTED');
    expect(bucketOf('PICKING')).toBe('PREPARING');
    expect(bucketOf('PACKING')).toBe('PREPARING');
    expect(bucketOf('PACKED')).toBe('READY');
    expect(bucketOf('ASSIGNED')).toBe('HANDED_OFF');
    expect(bucketOf('PICKED_UP')).toBe('HANDED_OFF');
    expect(bucketOf('IN_TRANSIT')).toBe('HANDED_OFF');
    expect(bucketOf('DELIVERED')).toBe('COMPLETED');
    expect(bucketOf('CANCELLED')).toBe('CANCELLED');
    expect(bucketOf('UNKNOWN_X')).toBe('HANDED_OFF');
  });
});

describe('primaryCta', () => {
  it('Accept for NEW', () => {
    expect(primaryCta('PAYMENT_CONFIRMED')).toEqual({ label: 'Accept', to: 'STORE_ACCEPTED' });
  });
  it('Start preparing for ACCEPTED', () => {
    expect(primaryCta('STORE_ACCEPTED')).toEqual({ label: 'Start preparing', to: 'PICKING' });
  });
  it('Mark ready for PREPARING (PICKING and PACKING)', () => {
    expect(primaryCta('PICKING')).toEqual({ label: 'Mark ready', to: 'PACKED' });
    expect(primaryCta('PACKING')).toEqual({ label: 'Mark ready', to: 'PACKED' });
  });
  it('no CTA for READY or later', () => {
    expect(primaryCta('PACKED')).toBeNull();
    expect(primaryCta('ASSIGNED')).toBeNull();
    expect(primaryCta('DELIVERED')).toBeNull();
    expect(primaryCta('CANCELLED')).toBeNull();
  });
  it('never suggests DELIVERED — partner cannot deliver', () => {
    for (const s of ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(primaryCta(s)?.to).not.toBe('DELIVERED');
    }
  });
});

describe('canCancel', () => {
  it('true while machine can still reach CANCELLED', () => {
    expect(canCancel('PAYMENT_CONFIRMED')).toBe(true);
    expect(canCancel('STORE_ACCEPTED')).toBe(true);
    expect(canCancel('PICKING')).toBe(true);
  });
  it('false for READY and later', () => {
    expect(canCancel('PACKED')).toBe(false);
    expect(canCancel('DELIVERED')).toBe(false);
    expect(canCancel('CANCELLED')).toBe(false);
  });
});

describe('stockLevel', () => {
  it('0 → OUT', () => expect(stockLevel(0)).toBe('OUT'));
  it('null/undefined → OUT', () => {
    expect(stockLevel(null)).toBe('OUT');
    expect(stockLevel(undefined)).toBe('OUT');
  });
  it('1–5 → LOW', () => {
    expect(stockLevel(1)).toBe('LOW');
    expect(stockLevel(5)).toBe('LOW');
  });
  it('6+ → IN', () => expect(stockLevel(6)).toBe('IN'));
  it('labels', () => {
    expect(stockLabel('OUT')).toBe('Out');
    expect(stockLabel('LOW')).toBe('Low');
    expect(stockLabel('IN')).toBe('In stock');
  });
});

describe('storeStatusLabel', () => {
  it('maps intake modes', () => {
    expect(storeStatusLabel('OPEN', false)).toBe('Open');
    expect(storeStatusLabel('PAUSED', true)).toBe('Paused');
    expect(storeStatusLabel('CLOSED', true)).toBe('Closed');
    expect(storeStatusLabel('BUSY', true)).toBe('Busy');
    expect(storeStatusLabel('SCHEDULED', true)).toBe('Scheduled');
  });
  it('falls back to isOpen', () => {
    expect(storeStatusLabel(undefined, false)).toBe('Closed');
    expect(storeStatusLabel(undefined, true)).toBe('Open');
  });
});

describe('intakeAction', () => {
  it('OPEN/BUSY → Pause', () => {
    expect(intakeAction('OPEN')).toEqual({ to: 'PAUSED', label: 'Pause' });
    expect(intakeAction('BUSY')).toEqual({ to: 'PAUSED', label: 'Pause' });
  });
  it('PAUSED/CLOSED → Resume', () => {
    expect(intakeAction('PAUSED')).toEqual({ to: 'OPEN', label: 'Resume' });
    expect(intakeAction('CLOSED')).toEqual({ to: 'OPEN', label: 'Resume' });
  });
});

describe('delayTag', () => {
  const NOW = Date.parse('2026-01-10T12:00:00Z');
  it('no SLA → no chip even when old', () => {
    const old = new Date(NOW - 60 * 60 * 1000).toISOString();
    expect(delayTag(old, 0, NOW)).toEqual({ kind: 'none', label: '' });
    expect(delayTag(old, null, NOW)).toEqual({ kind: 'none', label: '' });
    expect(delayTag(old, undefined, NOW)).toEqual({ kind: 'none', label: '' });
  });
  it('age under half SLA → none', () => {
    const t = new Date(NOW - 3 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW).kind).toBe('none');
  });
  it('age past half SLA → aging', () => {
    const t = new Date(NOW - 12 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'aging', label: 'Aging 12m' });
  });
  it('age past SLA → over', () => {
    const t = new Date(NOW - 25 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'over', label: 'SLA +5m' });
  });
  it('age ≥ 1 day → Nd late', () => {
    const t = new Date(NOW - 25 * 60 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'over', label: '1d late' });
  });
  it('missing createdAt → none', () => {
    expect(delayTag(undefined, 20, NOW).kind).toBe('none');
    expect(delayTag(null, 20, NOW).kind).toBe('none');
    expect(delayTag('not-a-date', 20, NOW).kind).toBe('none');
  });
});

describe('pickPriority', () => {
  const A = { status: 'PAYMENT_CONFIRMED', createdAt: '2026-01-10T10:00:00Z' };
  const B = { status: 'PAYMENT_CONFIRMED', createdAt: '2026-01-10T09:00:00Z' };
  const C = { status: 'STORE_ACCEPTED', createdAt: '2026-01-10T08:00:00Z' };
  it('picks oldest NEW over ACCEPTED', () => {
    expect(pickPriority([A, B, C])).toBe(B);
  });
  it('NEW always outranks ACCEPTED regardless of age', () => {
    expect(pickPriority([A, C])).toBe(A);
  });
  it('falls back to oldest ACCEPTED when no NEW', () => {
    expect(pickPriority([{ status: 'STORE_ACCEPTED', createdAt: '2026-01-10T09:30:00Z' }, C])).toBe(C);
    expect(pickPriority([C])).toBe(C);
  });
  it('null when nothing actionable', () => {
    expect(pickPriority([{ status: 'PACKED' }])).toBeNull();
    expect(pickPriority([])).toBeNull();
  });
});

describe('parsePaisaInput', () => {
  it('accepts integer ≥ 1', () => {
    expect(parsePaisaInput('1')).toBe(1);
    expect(parsePaisaInput(' 1990 ')).toBe(1990);
  });
  it('rejects float, zero, negative, empty, garbage', () => {
    expect(parsePaisaInput('19.5')).toBeNull();
    expect(parsePaisaInput('0')).toBeNull();
    expect(parsePaisaInput('-100')).toBeNull();
    expect(parsePaisaInput('')).toBeNull();
    expect(parsePaisaInput('abc')).toBeNull();
  });
});
