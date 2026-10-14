/**
 * Profile presentation helpers — pure, testable, UI-agnostic.
 * Maps raw backend/state values to rider-meaningful display strings.
 */
/** Mask a phone number for display: +919876543210 → +91•••••3210. */
export function maskPhone(phone) {
    if (!phone)
        return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 4)
        return '••••';
    const country = phone.startsWith('+') ? '+' : '';
    const last2 = digits.slice(-2);
    return `${country}${'•'.repeat(Math.max(digits.length - 2, 4))}${last2}`;
}
/** Rider display name: verified name, else "Rider" + short id, else fallback. */
export function riderDisplayName(name, riderId, fallback) {
    if (name && name.trim())
        return name.trim();
    if (riderId)
        return `${fallback} ${shortId(riderId)}`;
    return fallback;
}
/** Short id: first 8 chars of a uuid, or the id itself if shorter. */
export function shortId(id) {
    if (!id)
        return '';
    return id.length > 8 ? id.slice(0, 8) : id;
}
/** Initials for avatar: first letters of first two name words. */
export function riderInitials(name) {
    if (!name || !name.trim())
        return 'FR';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1)
        return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
}
/**
 * Compact availability + device status for Profile.
 * Never exposes raw internal terms (SYNCING, ACQUIRING, closed).
 * GPS/location problems are device issues — never account problems.
 */
export function availabilitySummary(input) {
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
//# sourceMappingURL=profile-utils.js.map