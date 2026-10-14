/**
 * ConfigProvider — feature flags for buyer-mobile.
 *
 * Boot sequence:
 * 1. Load DEFAULT_FLAGS from @faltu/config into state (instant, no async)
 * 2. Attempt GET /config/flags from backend
 * 3. Backend response overrides defaults; failures are non-fatal (keep defaults)
 * 4. Poll backend every 5 min for flag updates
 *
 * Usage:
 *   const { flags } = useConfig();
 *   const enabled = useFeatureFlag('checkout_v2');
 *
 * **Status:** Implemented (P0/P1)
 */
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type { FeatureFlag } from '@faltu/config';
import { logEvent } from '../observability/logger';

const FLAG_POLL_MS = 5 * 60 * 1000; // 5 min

export interface ConfigContextValue {
  flags: ReadonlyMap<string, FeatureFlag>;
  isFlagEnabled: (key: string) => boolean;
}

const ConfigCtx = createContext<ConfigContextValue>({
  flags: new Map(),
  isFlagEnabled: () => false,
});

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [flags, setFlags] = useState<Map<string, FeatureFlag>>(new Map());
  const flagsRef = useRef(flags);
  flagsRef.current = flags;

  const fetchFlags = useCallback(async () => {
    // defaults.ts only — '@faltu/config' index pulls server routes (express) that Metro can't bundle
    const { DEFAULT_FLAGS } = await import('@faltu/config/defaults');
    const next = new Map<string, FeatureFlag>();
    for (const f of DEFAULT_FLAGS) next.set(f.key, f);
    try {
      const { getApiClient } = await import('../infrastructure/apiClient');
      const api = getApiClient();
      const backendFlags = await api.listFlags() ?? [];
      for (const f of backendFlags) next.set(f.key, f);
    } catch { /* non-fatal */ }
    setFlags(next);
  }, []);

  useEffect(() => {
    void fetchFlags();
    const interval = setInterval(() => { void fetchFlags(); }, FLAG_POLL_MS);
    return () => clearInterval(interval);
  }, [fetchFlags]);

  const isFlagEnabled = useCallback((key: string) => {
    const enabled = flagsRef.current.get(key)?.enabled ?? false;
    logEvent('config.flag_eval', { key, enabled });
    return enabled;
  }, []);

  return (
    <ConfigCtx.Provider value={{ flags, isFlagEnabled }}>
      {children}
    </ConfigCtx.Provider>
  );
}

export function useConfig(): ConfigContextValue {
  return useContext(ConfigCtx);
}

export function useFeatureFlag(key: string): boolean {
  return useContext(ConfigCtx).isFlagEnabled(key);
}
