/**
 * ThemeProvider — wraps useFaltuTheme into a React context so all screens
 * and components can consume tokens without prop-drilling.
 *
 * Appearance: user choice (light | dark | system) is persisted in
 * AsyncStorage and wins over the OS scheme unless set to `system`.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFaltuTheme, type FaltuTheme } from '@faltu/web-tokens/rn';
import { logEvent } from '../observability/logger';

export type AppearanceMode = 'system' | 'light' | 'dark';

export const APPEARANCE_KEY = 'faltu:settings:appearance';

interface ThemeContextValue extends FaltuTheme {
  isDark: boolean;
  appearance: AppearanceMode;
  setAppearance: (mode: AppearanceMode) => void;
}

const ThemeCtx = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [appearance, setAppearanceState] = useState<AppearanceMode>('system');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    const hydrateAppearance = async () => {
      try {
        const stored = await AsyncStorage.getItem(APPEARANCE_KEY);
        if (active && (stored === 'light' || stored === 'dark' || stored === 'system')) {
          setAppearanceState(stored);
        }
      } catch {
        // A storage read failure must not block the buyer app from opening.
      } finally {
        if (active) setHydrated(true);
      }
    };
    void hydrateAppearance();
    return () => { active = false; };
  }, []);

  const setAppearance = useCallback((mode: AppearanceMode) => {
    setAppearanceState(mode);
    void AsyncStorage.setItem(APPEARANCE_KEY, mode).catch(() => {
      // Keep the in-memory appearance responsive even when persistence fails.
    });
    logEvent('appearance_changed', { mode });
  }, []);

  // undefined lets the hook follow the OS scheme (mode = system).
  const theme = useFaltuTheme({
    dark: appearance === 'dark' ? true : appearance === 'light' ? false : undefined,
  });
  return (
    <ThemeCtx.Provider value={{ ...theme, appearance, setAppearance }}>
      {hydrated ? children : <View style={{ flex: 1, backgroundColor: theme.colors.bg }} />}
    </ThemeCtx.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

/** Dark-mode flag that is safe to call outside <ThemeProvider> (e.g. in unit
 *  tests or optional contexts): falls back to light when no provider exists. */
export function useIsDark(): boolean {
  const ctx = useContext(ThemeCtx);
  return ctx?.isDark ?? false;
}
