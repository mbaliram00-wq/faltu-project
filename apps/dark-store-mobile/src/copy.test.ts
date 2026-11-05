import { describe, expect, it } from 'vitest';
import { t } from './copy.js';

describe('dark-store pickup handover copy', () => {
  it('provides English and Hindi instructions for store staff', () => {
    expect(t('en', 'pickupHandoverTitle')).toBe('Pickup handover — assigned orders');
    expect(t('hi', 'pickupHandoverIssue')).toBe('कोड जारी करें');
    expect(t('hi', 'pickupHandoverInstruction')).toContain('आमने-सामने');
  });

  it('keeps new handover wording on the English fallback until Bhojpuri review', () => {
    expect(t('bho', 'pickupHandoverTitle')).toBe('Pickup handover — assigned orders');
  });
});
