import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  state: {
    isDevice: true,
    platform: 'android',
    tokenListener: null as ((token: unknown) => void) | null,
  },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getDevicePushTokenAsync: vi.fn(),
  addPushTokenListener: vi.fn(),
  removePushTokenListener: vi.fn(),
}));

vi.mock('expo-device', () => ({
  get isDevice() {
    return mocks.state.isDevice;
  },
}));

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mocks.state.platform;
    },
  },
}));

vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: mocks.setNotificationHandler,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  getDevicePushTokenAsync: mocks.getDevicePushTokenAsync,
  addPushTokenListener: mocks.addPushTokenListener,
  addNotificationReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  getLastNotificationResponseAsync: vi.fn().mockResolvedValue(null),
}));

import {
  refreshPushRegistration,
  registerForPush,
  subscribeToPushTokenChanges,
} from './push.js';

describe('restaurant push registration lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state.isDevice = true;
    mocks.state.platform = 'android';
    mocks.state.tokenListener = null;
    mocks.setNotificationChannelAsync.mockResolvedValue(undefined);
    mocks.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mocks.requestPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mocks.getDevicePushTokenAsync.mockResolvedValue({ type: 'android', data: 'native-token-1' });
    mocks.addPushTokenListener.mockImplementation((listener: (token: unknown) => void) => {
      mocks.state.tokenListener = listener;
      return { remove: mocks.removePushTokenListener };
    });
  });

  it('does not request a token on simulators or web', async () => {
    mocks.state.isDevice = false;
    const register = vi.fn();

    await expect(registerForPush(register)).resolves.toBe('unavailable');
    expect(register).not.toHaveBeenCalled();
    expect(mocks.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('creates the Android channel before requesting permission', async () => {
    mocks.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    const register = vi.fn().mockResolvedValue(undefined);

    await expect(registerForPush(register)).resolves.toBe('registered');

    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith('orders', {
      name: 'New orders',
      importance: 4,
    });
    expect(mocks.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestPermissionsAsync.mock.invocationCallOrder[0]!,
    );
    expect(register).toHaveBeenCalledWith('native-token-1', 'android');
  });

  it('does not repeatedly prompt when a foreground retry finds denied permission', async () => {
    mocks.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    const register = vi.fn();

    await expect(refreshPushRegistration(register)).resolves.toBe('denied');
    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it('re-registers the current token on foreground without prompting', async () => {
    const register = vi.fn().mockResolvedValue(undefined);

    await expect(refreshPushRegistration(register)).resolves.toBe('registered');

    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(register).toHaveBeenCalledOnce();
    expect(register).toHaveBeenCalledWith('native-token-1', 'android');
  });

  it('registers a rotated token and suppresses duplicate successful rotations', async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    const onStatus = vi.fn();
    const onToken = vi.fn();
    const unsubscribe = subscribeToPushTokenChanges(register, onStatus, onToken);
    const listener = mocks.state.tokenListener;

    expect(listener).toBeTypeOf('function');
    listener?.({ type: 'android', data: 'native-token-2' });
    await vi.waitFor(() => expect(register).toHaveBeenCalledOnce());

    listener?.({ type: 'android', data: 'native-token-2' });
    await Promise.resolve();

    expect(register).toHaveBeenCalledOnce();
    expect(register).toHaveBeenCalledWith('native-token-2', 'android');
    expect(onToken).toHaveBeenCalledWith('native-token-2');
    expect(onStatus).toHaveBeenCalledWith('registered');
    unsubscribe();
    expect(mocks.removePushTokenListener).toHaveBeenCalledOnce();
  });

  it('keeps a failed rotation retryable', async () => {
    const register = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const onStatus = vi.fn();
    const unsubscribe = subscribeToPushTokenChanges(register, onStatus);
    const listener = mocks.state.tokenListener;

    listener?.({ type: 'android', data: 'native-token-3' });
    await vi.waitFor(() => expect(onStatus).toHaveBeenCalledWith('error'));

    listener?.({ type: 'android', data: 'native-token-3' });
    await vi.waitFor(() => expect(onStatus).toHaveBeenCalledWith('registered'));

    expect(register).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('serializes token writes and preserves only the newest queued rotation', async () => {
    let finishFirst: (() => void) | undefined;
    const firstWrite = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const register = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockResolvedValue(undefined);
    const onStatus = vi.fn();
    const unsubscribe = subscribeToPushTokenChanges(register, onStatus);
    const listener = mocks.state.tokenListener;

    listener?.({ type: 'android', data: 'native-token-4' });
    listener?.({ type: 'android', data: 'native-token-5' });
    listener?.({ type: 'android', data: 'native-token-6' });

    expect(register).toHaveBeenCalledTimes(1);
    finishFirst?.();

    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(2));
    expect(register.mock.calls.map((call) => call[0])).toEqual([
      'native-token-4',
      'native-token-6',
    ]);
    expect(onStatus).toHaveBeenCalledWith('registered');
    unsubscribe();
  });
});
