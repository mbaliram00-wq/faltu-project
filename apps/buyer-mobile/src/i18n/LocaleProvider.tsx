import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isLocale, t as translate, type Locale } from './account';
import { logEvent } from '../observability/logger';

export const LOCALE_KEY = 'faltu:settings:locale';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const LocaleCtx = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');
  const hasExplicitSelection = useRef(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(LOCALE_KEY).then((stored) => {
      if (active && !hasExplicitSelection.current && isLocale(stored)) setLocaleState(stored);
    }).catch(() => {
      if (active) logEvent('locale_restore_failed');
    });
    return () => { active = false; };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    hasExplicitSelection.current = true;
    setLocaleState(next);
    void AsyncStorage.setItem(LOCALE_KEY, next).catch(() => {
      logEvent('locale_persist_failed');
    });
    logEvent('locale_changed', { locale: next });
  }, []);

  const tr = useCallback((key: string) => translate(locale, key), [locale]);

  return <LocaleCtx.Provider value={{ locale, setLocale, t: tr }}>{children}</LocaleCtx.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleCtx);
  if (!ctx) throw new Error('useLocale must be used inside LocaleProvider');
  return ctx;
}
