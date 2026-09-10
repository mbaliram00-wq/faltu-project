/**
 * Notification preferences — opt-out of streak/challenge/order pings per channel.
 * The consumer renders one row per channel + a save button.
 */

export type NotifChannel = 'order_updates' | 'streak' | 'challenges' | 'marketing';

export interface NotifPrefs {
  order_updates: boolean;
  streak: boolean;
  challenges: boolean;
  marketing: boolean;
}

export const DEFAULT_NOTIF_PREFS: NotifPrefs = {
  order_updates: true,
  streak: true,
  challenges: true,
  marketing: false,
};

export interface NotifPrefsView {
  prefs: NotifPrefs;
  /** Stable copy for the live region. */
  statusText: string;
  /** Channels that the platform must keep on (cannot be turned off). */
  required: readonly NotifChannel[];
}

export const REQUIRED_CHANNELS: readonly NotifChannel[] = ['order_updates'];

export function notifPrefs(current: NotifPrefs): NotifPrefsView {
  const enabledCount = Object.values(current).filter(Boolean).length;
  return {
    prefs: current,
    statusText: `${enabledCount} of ${Object.keys(current).length} channels on`,
    required: REQUIRED_CHANNELS,
  };
}

/** Apply a single toggle; required channels cannot be disabled. */
export function toggleNotif(prefs: NotifPrefs, channel: NotifChannel, on: boolean): NotifPrefs {
  if (REQUIRED_CHANNELS.includes(channel) && !on) return prefs;
  return { ...prefs, [channel]: on };
}
