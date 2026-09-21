import { useEffect, useState, type ReactNode } from 'react';

let booted = false;
let bootPromise: Promise<void> | null = null;

function boot(): Promise<void> {
  if (booted) return Promise.resolve();
  if (!bootPromise) {
    bootPromise = import('../main')
      .then(({ enableReactShell, init }) => {
        enableReactShell();
        return init();
      })
      .then(() => {
        booted = true;
      });
  }
  return bootPromise;
}

export function Bootstrap({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(booted);

  useEffect(() => {
    void boot().then(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <div className="page-container" style={{ padding: '2rem', textAlign: 'center' }} aria-busy="true" aria-label="Loading">
        <div className="skeleton-row" />
        <div className="skeleton-row" />
        <div className="skeleton-row" />
      </div>
    );
  }

  return <>{children}</>;
}
