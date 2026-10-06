/**
 * ServiceContext — single source of truth for Food / Grocery mode.
 * Home, Search, cart chrome, and analytics all read this. Do not fork mode.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ServiceMode } from '../components/ServiceSwitcher';
import { logEvent } from '../observability/logger';

export interface ServiceConfig {
  key: ServiceMode;
  label: string;
  icon: 'coffee' | 'shopping-bag';
  tint: string;
  tintSoft: string;
  onTint: string;
  searchPlaceholder: string;
  emptyMessage: string;
  homeSections: { primary: string; secondary: string };
}

export const FOOD_CONFIG: ServiceConfig = {
  key: 'food',
  label: 'Food',
  icon: 'coffee',
  tint: '#ea580c',
  tintSoft: '#fff7ed',
  onTint: '#ffffff',
  searchPlaceholder: 'Search restaurants, dishes & cuisines…',
  emptyMessage: 'No restaurants nearby',
  homeSections: { primary: 'Top Restaurants', secondary: 'Cuisines Near You' },
};

export const GROCERY_CONFIG: ServiceConfig = {
  key: 'grocery',
  label: 'Grocery',
  icon: 'shopping-bag',
  tint: '#16a34a',
  tintSoft: '#ecfdf5',
  onTint: '#ffffff',
  searchPlaceholder: 'Search products, brands & essentials…',
  emptyMessage: 'No stores delivering here',
  homeSections: { primary: 'Your usuals', secondary: 'Shop by category' },
};

const CONFIGS: Record<ServiceMode, ServiceConfig> = {
  food: FOOD_CONFIG,
  grocery: GROCERY_CONFIG,
};

const SERVICE_PREF_KEY = 'faltu_service_mode';

interface ServiceContextValue {
  mode: ServiceMode;
  config: ServiceConfig;
  setMode: (mode: ServiceMode) => void;
}

const ServiceCtx = createContext<ServiceContextValue | null>(null);

export function ServiceProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ServiceMode>('grocery');
  // A tap before AsyncStorage resolves must win. Late hydration used to
  // overwrite Grocery (just pinned) back to the previous Food preference —
  // search then ran the food catalog and returned nothing.
  const userChose = useRef(false);

  useEffect(() => {
    void AsyncStorage.getItem(SERVICE_PREF_KEY).then((stored) => {
      if (userChose.current) return;
      if (stored === 'food' || stored === 'grocery') setModeState(stored);
    });
  }, []);

  const setMode = useCallback((m: ServiceMode) => {
    userChose.current = true;
    setModeState((prev) => {
      if (prev === m) return prev;
      logEvent('service.mode', { mode: m });
      void AsyncStorage.setItem(SERVICE_PREF_KEY, m);
      return m;
    });
  }, []);

  return (
    <ServiceCtx.Provider value={{ mode, config: CONFIGS[mode], setMode }}>
      {children}
    </ServiceCtx.Provider>
  );
}

export function useService(): ServiceContextValue {
  const ctx = useContext(ServiceCtx);
  if (!ctx) throw new Error('useService must be used inside ServiceProvider');
  return ctx;
}
