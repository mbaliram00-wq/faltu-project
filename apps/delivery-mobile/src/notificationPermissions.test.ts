import { describe, expect, it } from 'vitest';
import { normalizeNotificationPermission } from './notificationPermissions';

/**
 * Contract under test: fail-closed normalization of expo-notifications
 * permission payloads whose TypeScript omits fields present in the native
 * runtime response. Never invent a permission state the payload does not
 * carry.
 */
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

  it('preserves a denied status', () => {
    expect(
      normalizeNotificationPermission({
        status: 'denied',
        granted: false,
        canAskAgain: false,
      }),
    ).toEqual({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    });
  });

  it('preserves an undetermined status', () => {
    expect(normalizeNotificationPermission({ status: 'undetermined' })).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
  });

  it('preserves canAskAgain true with a denied status', () => {
    expect(
      normalizeNotificationPermission({
        status: 'denied',
        granted: false,
        canAskAgain: true,
      }),
    ).toEqual({
      status: 'denied',
      granted: false,
      canAskAgain: true,
    });
  });

  it('treats canAskAgain values other than boolean true as false', () => {
    expect(
      normalizeNotificationPermission({ status: 'granted', canAskAgain: 'yes' }).canAskAgain,
    ).toBe(false);
    expect(
      normalizeNotificationPermission({ status: 'granted', canAskAgain: false }).canAskAgain,
    ).toBe(false);
  });

  it('fails closed for a null payload', () => {
    expect(normalizeNotificationPermission(null)).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
  });

  it('fails closed for non-object payloads', () => {
    expect(normalizeNotificationPermission(42)).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
    expect(normalizeNotificationPermission('granted')).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
    expect(normalizeNotificationPermission(true)).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
  });

  it('maps an unexpected status back to undetermined unless granted says otherwise', () => {
    // Unknown status without a granted flag — fail closed.
    expect(normalizeNotificationPermission({ status: 'blocked' })).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
    // The native layer asserted granted:true — trust the flag, derive the status.
    expect(normalizeNotificationPermission({ status: 'blocked', granted: true })).toEqual({
      status: 'granted',
      granted: true,
      canAskAgain: false,
    });
  });

  it('treats an array payload as a non-granted shape', () => {
    // typeof [] === 'object', but permission fields live nowhere on it.
    expect(normalizeNotificationPermission([])).toEqual({
      status: 'undetermined',
      granted: false,
      canAskAgain: false,
    });
  });
});
