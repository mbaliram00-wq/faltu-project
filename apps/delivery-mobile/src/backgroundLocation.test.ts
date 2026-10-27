/**
 * Background tracking gate: only an online rider with a live delivery and
 * the "Allow all the time" permission may hold a foreground service.
 */
import { describe, expect, it, vi } from 'vitest';

// react-native ships Flow source — vitest cannot parse it. Only Platform is
// used by the module under test. expo-task-manager needs native modules, so
// it is stubbed too: the task body is not what this test covers.
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-task-manager', () => ({ defineTask: () => {}, isTaskDefined: () => true }));

import { shouldTrackInBackground } from './backgroundLocation';

const base = {
  online: true,
  hasActiveDelivery: true,
  permission: 'granted' as const,
  backgroundPermission: 'granted' as const,
};

describe('shouldTrackInBackground', () => {
  it('tracks a rider mid-delivery with background permission', () => {
    expect(shouldTrackInBackground(base)).toBe(true);
  });

  it('keeps tracking a mid-delivery rider even when availability lapsed', () => {
    // Tracking follows the delivery, not the shift — dispatch must still see
    // the rider who is 5 minutes from the drop-off.
    expect(shouldTrackInBackground({ ...base, online: false })).toBe(true);
  });

  it('does not track an idle rider (no active delivery)', () => {
    expect(shouldTrackInBackground({ ...base, hasActiveDelivery: false })).toBe(false);
  });

  it('does not track without foreground permission', () => {
    expect(shouldTrackInBackground({ ...base, permission: 'denied' })).toBe(false);
  });

  it('does not track without "Allow all the time"', () => {
    expect(shouldTrackInBackground({ ...base, backgroundPermission: 'denied' })).toBe(false);
    expect(shouldTrackInBackground({ ...base, backgroundPermission: 'undetermined' })).toBe(false);
  });
});
