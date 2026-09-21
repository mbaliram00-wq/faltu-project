import type { ReactNode } from 'react';

// ponytail: React shell is self-contained; the legacy main.ts boot hook it used
// to call (enableReactShell/init) was never exported. Render children directly.
export function Bootstrap({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
