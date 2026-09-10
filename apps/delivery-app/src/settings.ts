/**
 * Settings helpers — rider app preferences.
 */

export interface RiderSettings {
  notifications: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  autoAccept: boolean;
  language: string;
  vehicleType: 'bike' | 'scooter' | 'car' | 'bicycle';
}

export const DEFAULT_SETTINGS: RiderSettings = {
  notifications: true,
  soundEnabled: true,
  vibrationEnabled: true,
  autoAccept: false,
  language: 'en',
  vehicleType: 'bike',
};

export function settingsDisplay(settings: RiderSettings): string {
  return [
    `Notifications: ${settings.notifications ? 'On' : 'Off'}`,
    `Sound: ${settings.soundEnabled ? 'On' : 'Off'}`,
    `Vibration: ${settings.vibrationEnabled ? 'On' : 'Off'}`,
    `Auto-accept: ${settings.autoAccept ? 'On' : 'Off'}`,
    `Language: ${settings.language}`,
    `Vehicle: ${settings.vehicleType}`,
  ].join(' · ');
}
