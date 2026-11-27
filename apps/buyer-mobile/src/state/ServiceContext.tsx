/**
 * ServiceContext — single source of truth for Food / Grocery mode.
 * Home, Search, cart chrome, and analytics all read this. Do not fork mode.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ServiceMode } from '../components/ServiceSwitcher';
import { useIsDark } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { logEvent } from '../observability/logger';

export interface ServiceConfig {
  key: ServiceMode;
  label: string;
  icon: 'coffee' | 'shopping-bag';
  /** Light-mode accent (used on light surfaces). */
  tint: string;
  tintSoft: string;
  onTint: string;
  /** Dark-mode accent (lighter, for contrast on dark surfaces). Falls back to `tint` when unset. */
  tintDark: string;
  tintSoftDark: string;
  onTintDark: string;
  searchPlaceholder: string;
  emptyMessage: string;
  homeSections: { primary: string; secondary: string };
}

export const FOOD_CONFIG: ServiceConfig = {
  key: 'food',
  label: 'Food',
  icon: 'coffee',
  tint: '#c2410c',
  tintSoft: '#fff7ed',
  onTint: '#ffffff',
  tintDark: '#fdba74',
  tintSoftDark: '#3a1c10',
  onTintDark: '#111827',
  searchPlaceholder: 'Search dishes & cuisines…',
  emptyMessage: 'No restaurants nearby',
  homeSections: { primary: 'Top Restaurants', secondary: 'Cuisines Near You' },
};

export const GROCERY_CONFIG: ServiceConfig = {
  key: 'grocery',
  label: 'Grocery',
  icon: 'shopping-bag',
  tint: '#166534',
  tintSoft: '#ecfdf5',
  onTint: '#ffffff',
  tintDark: '#4ade80',
  tintSoftDark: '#0f2e1c',
  onTintDark: '#111827',
  searchPlaceholder: 'Search products & brands…',
  emptyMessage: 'No stores delivering here',
  homeSections: { primary: 'Your usuals', secondary: 'Shop by category' },
};

const CONFIGS: Record<ServiceMode, ServiceConfig> = {
  food: FOOD_CONFIG,
  grocery: GROCERY_CONFIG,
};

/** Resolve the mode-appropriate accent for the active appearance (light/dark)
 *  without forcing every consumer to know about dark variants. */
function resolveConfig(base: ServiceConfig, isDark: boolean): ServiceConfig {
  if (!isDark) return base;
  return {
    ...base,
    tint: base.tintDark,
    tintSoft: base.tintSoftDark,
    onTint: base.onTintDark,
  };
}

const SERVICE_PREF_KEY = 'faltu_service_mode';

interface ServiceContextValue {
  mode: ServiceMode;
  config: ServiceConfig;
  setMode: (mode: ServiceMode) => void;
}

const ServiceCtx = createContext<ServiceContextValue | null>(null);

export function ServiceProvider({ children }: { children: React.ReactNode }) {
  const isDark = useIsDark();
  const { t } = useLocale();
  const [mode, setModeState] = useState<ServiceMode>('grocery');
  // A tap before AsyncStorage resolves must win. Late hydration used to
  // overwrite Grocery (just pinned) back to the previous Food preference —
  // search then ran the food catalog and returned nothing.
  const userChose = useRef(false);
  const modeRef = useRef<ServiceMode>('grocery');
  const writeTail = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SERVICE_PREF_KEY).then((stored) => {
      if (!active || userChose.current) return;
      if (stored === 'food' || stored === 'grocery') {
        modeRef.current = stored;
        setModeState(stored);
      }
    }).catch(() => {
      if (active) logEvent('service.mode_restore_failed');
    });
    return () => { active = false; };
  }, []);

  const setMode = useCallback((m: ServiceMode) => {
    const firstChoice = !userChose.current;
    userChose.current = true;
    const changed = modeRef.current !== m;
    if (changed) {
      modeRef.current = m;
      setModeState(m);
      logEvent('service.mode', { mode: m });
    }
    // Persist even an explicit first choice matching the default: a late
    // stored preference may otherwise return on the next app launch.
    if (!changed && !firstChoice) return;
    // Keep storage writes ordered and failures non-fatal to the current UI.
    writeTail.current = writeTail.current.then(async () => {
      await AsyncStorage.setItem(SERVICE_PREF_KEY, m);
    }).catch(() => { logEvent('service.mode_persist_failed'); });
  }, []);

  const resolved = resolveConfig(CONFIGS[mode], isDark);
  const config: ServiceConfig = {
    ...resolved,
    label: t(mode === 'food' ? 'service.food' : 'service.grocery'),
    searchPlaceholder: t(mode === 'food' ? 'service.searchFood' : 'service.searchGrocery'),
    emptyMessage: t(mode === 'food' ? 'service.emptyFood' : 'service.emptyGrocery'),
    homeSections: {
      primary: t(mode === 'food' ? 'service.homeFoodPrimary' : 'service.homeGroceryPrimary'),
      secondary: t(mode === 'food' ? 'service.homeFoodSecondary' : 'service.homeGrocerySecondary'),
    },
  };

  return (
    <ServiceCtx.Provider value={{ mode, config, setMode }}>
      {children}
    </ServiceCtx.Provider>
  );
}

export function useService(): ServiceContextValue {
  const ctx = useContext(ServiceCtx);
  if (!ctx) throw new Error('useService must be used inside ServiceProvider');
  return ctx;
}
