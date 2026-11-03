import { describe, expect, it } from 'vitest';
import { normalizeNotificationPermission } from './notificationPermissions';

describe('normalizeNotificationPermission', () => {
  it('recognizes a granted status payload', () => {
    expect(
      normalizeNotificationPermission({
        status: 'granted',
        granted: true,
        canAskAgain: true,
      }),
    ).toEqual({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
  });

  it('recognizes a granted-only payload', () => {
    expect(normalizeNotificationPermission({ granted: true })).toEqual({
      status: 'granted',
      granted: true,
      canAskAgain: false,
    });
  });

  it('fails closed for a null payload', () => {
    expect(normalizeNotificationPermission(null)).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
  });
});
