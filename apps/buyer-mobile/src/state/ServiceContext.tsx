/**
 * ServiceContext — single source of truth for which service mode the user is in.
 * Replaces the bare `serviceMode` string in HomeContext with a typed config object.
 *
 * ponytail: dual-cart uses two cart keys in CartProvider. This context only
 * provides the mode + service-specific metadata. No UI logic here.
 */
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { light } from '@faltu/web-tokens/rn';
import type { ServiceMode } from '../components/ServiceSwitcher';

export interface ServiceConfig {
  key: ServiceMode;
  label: string;
  icon: 'sun' | 'shopping-bag';
  /** Warm accent for food, cool accent for grocery */
  tint: string;
  /** Placeholder text for search bar */
  searchPlaceholder: string;
  /** Empty state message when no products */
  emptyMessage: string;
  /** Home screen section labels */
  homeSections: {
    primary: string;
    secondary: string;
  };
}

const FOOD_CONFIG: ServiceConfig = {
  key: 'food',
  label: 'Food',
  icon: 'sun',
  tint: light.colors.accent,
  searchPlaceholder: 'Search restaurants, cuisines, dishes…',
  emptyMessage: 'No restaurants nearby',
  homeSections: {
    primary: 'Popular near you',
    secondary: 'What are you craving?',
  },
};

const GROCERY_CONFIG: ServiceConfig = {
  key: 'grocery',
  label: 'Grocery',
  icon: 'shopping-bag',
  tint: light.colors.statusSuccess,
  searchPlaceholder: 'Search products, brands, categories…',
  emptyMessage: 'No stores delivering here',
  homeSections: {
    primary: 'Frequently bought',
    secondary: 'Shop by category',
  },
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

  // Load persisted preference on boot
  useEffect(() => {
    void AsyncStorage.getItem(SERVICE_PREF_KEY).then((stored) => {
      if (stored === 'food' || stored === 'grocery') {
        setModeState(stored);
      }
    });
  }, []);

  const setMode = useCallback((m: ServiceMode) => {
    setModeState(m);
    void AsyncStorage.setItem(SERVICE_PREF_KEY, m);
  }, []);

  const value: ServiceContextValue = {
    mode,
    config: CONFIGS[mode],
    setMode,
  };

  return <ServiceCtx.Provider value={value}>{children}</ServiceCtx.Provider>;
}

export function useService(): ServiceContextValue {
  const ctx = useContext(ServiceCtx);
  if (!ctx) throw new Error('useService must be used inside ServiceProvider');
  return ctx;
}

export { FOOD_CONFIG, GROCERY_CONFIG };
