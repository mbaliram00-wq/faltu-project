/**
 * Biometric auth gate (P3-05).
 * Wraps sensitive actions (checkout, reorder) in a biometric prompt.
 * Falls back to no-op when device doesn't support biometrics.
 */
import * as LocalAuthentication from 'expo-local-authentication';

let supported = false;

/** Call once on boot to check hardware support. */
export async function initBiometric(): Promise<boolean> {
  try {
    const compat = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    supported = compat && enrolled;
  } catch {
    supported = false;
  }
  return supported;
}

/** Prompt biometric auth. Returns true if authenticated, false/null if skipped/failed. */
export async function requireBiometric(reason: string): Promise<boolean> {
  if (!supported) return true; // no hardware → skip
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
