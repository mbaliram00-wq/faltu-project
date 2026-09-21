import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useStore } from '../../state/store';

type ServiceMode = 'grocery' | 'restaurants';

interface ServiceContextValue {
  mode: ServiceMode;
  isGrocery: boolean;
  isRestaurants: boolean;
}

const ServiceContext = createContext<ServiceContextValue>({
  mode: 'grocery',
  isGrocery: true,
  isRestaurants: false,
});

export function useService() {
  return useContext(ServiceContext);
}

export function ServiceProvider({ children }: { children: ReactNode }) {
  const mode = useStore((s) => (s as Record<string, unknown>)['serviceMode'] as ServiceMode ?? 'grocery');

  useEffect(() => {
    document.documentElement.dataset['mode'] = mode;
  }, [mode]);

  return (
    <ServiceContext.Provider value={{ mode, isGrocery: mode === 'grocery', isRestaurants: mode === 'restaurants' }}>
      {children}
    </ServiceContext.Provider>
  );
}
