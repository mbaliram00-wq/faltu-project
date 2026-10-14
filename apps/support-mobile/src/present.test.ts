import { describe, expect, it } from 'vitest';
import {
  actorLabel,
  canCancel,
  canSettle,
  isActiveDelivery,
  isTerminalCancelled,
  itemLabel,
  looksLikeUuid,
  short,
  statusPhrase,
} from './present';

describe('cancel eligibility', () => {
  it('allows cancel before a rider picks up', () => {
    for (const s of ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(canCancel(s)).toBe(true);
    }
  });

  it('forbids cancel on any cancelled order', () => {
    expect(canCancel('CANCELLED')).toBe(false);
  });

  it('forbids cancel once a rider holds the order or later', () => {
    for (const s of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'REFUNDED', 'SETTLED']) {
      expect(canCancel(s)).toBe(false);
    }
  });

  it('only offers settlement from SETTLEMENT_PENDING', () => {
    expect(canSettle('SETTLEMENT_PENDING')).toBe(true);
    expect(canSettle('RETURNED')).toBe(false);
    expect(canSettle('CANCELLED')).toBe(false);
  });

  it('flags terminal cancelled orders', () => {
    expect(isTerminalCancelled('CANCELLED')).toBe(true);
    expect(isTerminalCancelled('REFUNDED')).toBe(true);
    expect(isTerminalCancelled('STORE_ACCEPTED')).toBe(false);
  });
});

describe('statusPhrase', () => {
  it('translates known statuses', () => {
    expect(statusPhrase('PAYMENT_CONFIRMED')).toBe('Payment confirmed');
    expect(statusPhrase('STORE_ACCEPTED')).toBe('Store accepted the order');
    expect(statusPhrase('CANCELLED')).toBe('Order cancelled');
  });

  it('passes unknown statuses through', () => {
    expect(statusPhrase('MYSTERY')).toBe('MYSTERY');
  });
});

describe('actorLabel', () => {
  it('maps seed ids to seeded roles', () => {
    expect(actorLabel('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).toBe('picker');
    expect(actorLabel('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).toBe('rider');
    expect(actorLabel('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')).toBe('support');
    expect(actorLabel('11111111-1111-4111-8111-111111111111')).toBe('buyer');
  });

  it('falls back to staff for unknown ids', () => {
    expect(actorLabel('7c9e6679-7425-40de-944b-e07fc1f90ae7')).toBe('staff');
  });
});

describe('itemLabel', () => {
  it('uses the hydrated product name when present', () => {
    expect(itemLabel({ productId: '33333333-3333-4333-8333-333333333333', name: 'Amul Butter 500 g' })).toBe(
      'Amul Butter 500 g',
    );
  });

  it('falls back to a neutral label when the API omitted the name', () => {
    expect(itemLabel({ productId: '33333333-3333-4333-8333-333333333333' })).toBe('Item');
    expect(itemLabel({ productId: 'x', name: '   ' })).toBe('Item');
  });
});

describe('misc', () => {
  it('shortens ids and leaves short ones', () => {
    expect(short('1234567890abcdef')).toBe('12345678…');
    expect(short('abc')).toBe('abc');
  });

  it('validates uuid shape', () => {
    expect(looksLikeUuid('09e6eb4f-8c2f-4cdb-934c-6877d86643e7')).toBe(true);
    expect(looksLikeUuid('09e6eb4f-8c2f-4cdb')).toBe(false);
    expect(looksLikeUuid('nope')).toBe(false);
  });

  it('knows active delivery statuses', () => {
    expect(isActiveDelivery('IN_TRANSIT')).toBe(true);
    expect(isActiveDelivery('PACKED')).toBe(false);
  });
});
