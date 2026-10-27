/**
 * Phone normalization for the OTP flow (India default +91).
 * Same rules as the mobile apps: strip spaces/brackets, 10-15 digits, `+`
 * prefix is kept as-is.
 */
export function toPhoneE164(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '').trim();
  if (!/^\+?\d{10,15}$/.test(digits)) return null;
  if (digits.startsWith('+')) return digits;
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}
