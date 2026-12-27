/**
 * biometric module tests — verifies the gate logic and degraded behavior.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock expo-local-authentication
vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn().mockResolvedValue(true),
  isEnrolledAsync: vi.fn().mockResolvedValue(true),
  authenticateAsync: vi.fn().mockResolvedValue({ success: true }),
}));

describe('biometric gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requireBiometric returns true when auth succeeds', async () => {
    const { requireBiometric } = await import('./biometric');
    // Force re-init
    const { initBiometric } = await import('./biometric');
    await initBiometric();
    const result = await requireBiometric('Test auth');
    expect(result).toBe(true);
  });

  it('requireBiometric returns false when auth fails', async () => {
    const LA = await import('expo-local-authentication');
    (LA.authenticateAsync as any).mockResolvedValueOnce({ success: false });
    const { initBiometric, requireBiometric } = await import('./biometric');
    // Each case establishes its own hardware state; the module caches support.
    expect(await initBiometric()).toBe(true);
    const result = await requireBiometric('Test auth');
    expect(result).toBe(false);
  });

  it('initBiometric returns false when no hardware', async () => {
    const LA = await import('expo-local-authentication');
    (LA.hasHardwareAsync as any).mockResolvedValueOnce(false);
    const { initBiometric } = await import('./biometric');
    const result = await initBiometric();
    expect(result).toBe(false);
  });
});
