/**
 * AuthContext — shared JWT state across all tab screens.
 * Lifted to App level so pasting JWT on Home works for all tabs.
 * Hidden behind a "Developer" section in Profile in Phase 2.
 */
import React, { createContext, useContext, useState } from 'react';

const AuthCtx = createContext<{ token: string; setToken: (t: string) => void }>({
  token: '',
  setToken: () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState('');
  return <AuthCtx.Provider value={{ token, setToken }}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  return useContext(AuthCtx);
}
