/**
 * ThemeProvider — wraps useFaltuTheme into a React context so all screens
 * and components can consume tokens without prop-drilling.
 */
import React, { createContext, useContext } from 'react';
import { useFaltuTheme, type FaltuTheme } from '@faltu/web-tokens/rn';

interface ThemeContextValue extends FaltuTheme {
  isDark: boolean;
}

const ThemeCtx = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useFaltuTheme();
  return <ThemeCtx.Provider value={theme}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
