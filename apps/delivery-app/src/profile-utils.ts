/**
 * Profile presentation helpers — pure, testable, UI-agnostic.
 * Maps raw backend/state values to rider-meaningful display strings.
 */

/** Mask a phone number for display: +919876543210 → +91•••••3210. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  const country = phone.startsWith('+') ? '+' : '';
  const last2 = digits.slice(-2);
  return `${country}${'•'.repeat(Math.max(digits.length - 2, 4))}${last2}`;
}

/** Rider display name: verified name, else "Rider" + short id, else fallback. */
export function riderDisplayName(
  name: string | null | undefined,
  riderId: string,
  fallback: string,
): string {
  if (name && name.trim()) return name.trim();
  if (riderId) return `${fallback} ${shortId(riderId)}`;
  return fallback;
}

/** Short id: first 8 chars of a uuid, or the id itself if shorter. */
export function shortId(id: string): string {
  if (!id) return '';
  return id.length > 8 ? id.slice(0, 8) : id;
}

/** Initials for avatar: first letters of first two name words. */
export function riderInitials(name: string | null | undefined): string {
  if (!name || !name.trim()) return 'FR';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}

export interface AvailabilitySummary {
  /** Rider-meaningful one-line status. */
  label: string;
  /** true = green/success, false = amber/warning, null = neutral/muted. */
  tone: 'success' | 'warning' | 'muted';
  /** True when rider needs to act (permission missing, GPS off, sync failed). */
  needsAttention: boolean;
}

/**
 * Compact availability + device status for Profile.
 * Never exposes raw internal terms (SYNCING, ACQUIRING, closed).
 * GPS/location problems are device issues — never account problems.
 */
export function availabilitySummary(input: {
  online: boolean | null;
  confirmedOnline: boolean | null;
  locationUsable: boolean;
  locationPermission: 'granted' | 'denied' | 'undetermined';
  gpsEnabled: boolean;
  t: (key: string) => string;
}): AvailabilitySummary {
  const { online, confirmedOnline, locationUsable, locationPermission, gpsEnabled, t } = input;

  if (!gpsEnabled) {
    return { label: t('profile.statusGpsOff'), tone: 'warning', needsAttention: true };
  }
  if (locationPermission !== 'granted') {
    return { label: t('profile.statusLocationDenied'), tone: 'warning', needsAttention: true };
  }
  if (!locationUsable) {
    return { label: t('profile.statusLocationUnusable'), tone: 'warning', needsAttention: true };
  }
  if (online || confirmedOnline) {
    return { label: t('profile.statusOnline'), tone: 'success', needsAttention: false };
  }
  return { label: t('profile.statusOffline'), tone: 'muted', needsAttention: false };
}
