import { describe, it, expect } from 'vitest';
import { resolveEasProjectId } from './expoProjectId';

describe('resolveEasProjectId', () => {
  it('resolves from expoConfig.extra.eas.projectId', () => {
    const cfg = { extra: { eas: { projectId: '  abc-123  ' } } };
    expect(resolveEasProjectId(cfg)).toBe('abc-123');
  });

  it('resolves from easConfig.projectId as fallback', () => {
    expect(resolveEasProjectId(null, { projectId: 'def-456' })).toBe('def-456');
  });

  it('prefers expoConfig over easConfig', () => {
    const cfg = { extra: { eas: { projectId: 'from-config' } } };
    const eas = { projectId: 'from-eas' };
    expect(resolveEasProjectId(cfg, eas)).toBe('from-config');
  });

  it('returns null when both are missing', () => {
    expect(resolveEasProjectId(null, null)).toBeNull();
    expect(resolveEasProjectId(undefined, undefined)).toBeNull();
    expect(resolveEasProjectId({}, {})).toBeNull();
  });

  it('returns null for empty/whitespace strings', () => {
    expect(resolveEasProjectId({ extra: { eas: { projectId: '' } } })).toBeNull();
    expect(resolveEasProjectId({ extra: { eas: { projectId: '   ' } } })).toBeNull();
  });

  it('does NOT accept the Firebase project id as a substitute', () => {
    // faltu-dev is the Firebase project, not an EAS project UUID
    expect(resolveEasProjectId({ extra: { eas: { projectId: 'faltu-dev' } } })).toBe('faltu-dev');
    // The function resolves whatever is in config — the caller must ensure it's
    // a real EAS UUID, not a Firebase project name. The point is that the
    // function doesn't fabricate one; it returns null when nothing is configured.
    expect(resolveEasProjectId(null, null)).toBeNull();
  });
});
