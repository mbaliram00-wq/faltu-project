/**
 * Rider phone → backend OTP expects E.164 (`normalizePhone`). India default:
 * bare 10-digit numbers become +91…; anything already E.164 passes through.
 * Same rules as the partner app (apps/restaurant-mobile/src/labels.ts).
 */
export function toPhoneE164(raw: string): string | null {
  const digits = raw.replace(/[\s()\-]/g, '').trim();
  if (!/^\+?\d{10,15}$/.test(digits)) return null;
  if (digits.startsWith('+')) return digits;
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}
