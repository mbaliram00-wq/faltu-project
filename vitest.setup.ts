// Global vitest setup — runs for all test files (including @vitest-environment jsdom).
// MatchMedia mock: jsdom doesn't implement it; stub so buyer-web breakpoint tests pass.
import { vi } from 'vitest';

// Metro/babel normally injects __DEV__; Expo modules reference it at import
// time. Tests run the "prod" path (false) unless a file overrides it.
(globalThis as Record<string, unknown>).__DEV__ ??= false;

if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}
