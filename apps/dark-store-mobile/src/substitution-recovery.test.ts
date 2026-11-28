import { describe, expect, it } from 'vitest';
import { recordedReplacement } from './substitution-recovery';
import { LOCALES, t } from './copy';

describe('dark-store substitution recovery', () => {
  it.each([true, false])('recognizes recorded replacement, same target=%s', sameTarget => {
    expect(recordedReplacement({ status: 409, code: 'CONFLICT',
      details: { code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget } }))
      .toBe(sameTarget ? 'same' : 'different');
  });
  it.each([null, {}, { status: 500, code: 'CONFLICT', details: { code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget: true } },
    { status: 409, code: 'CONFLICT', details: { code: 'ALREADY_SUBSTITUTED', sameTarget: true } },
    { status: 409, code: 'CONFLICT', details: { code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget: 'true' } },
    { status: 409, code: 'CONFLICT', details: { code: 'STALE_ORDER_VERSION', refreshRequired: true, sameTarget: true } },
  ])('does not treat an unrelated or malformed error as recorded: %j', error => {
    expect(recordedReplacement(error)).toBeNull();
  });
  it.each(LOCALES)('has recovery messages for $id', ({ id }) => {
    for (const key of ['subTotalUnchanged', 'subRecorded', 'subDifferent', 'subUnconfirmed', 'subSaved'] as const) {
      expect(t(id, key).trim().length).toBeGreaterThan(0);
    }
  });
});
