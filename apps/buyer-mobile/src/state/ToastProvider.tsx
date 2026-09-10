import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  body?: string;
  durationMs: number;
}

const KIND_DEFAULT_DURATION: Record<ToastKind, number> = {
  success: 2000,
  info: 3000,
  warning: 4000,
  error: 5000,
};

interface ToastContextValue {
  toasts: ToastItem[];
  toast: (kind: ToastKind, title: string, body?: string, durationMs?: number) => string;
  dismiss: (id: string) => void;
}

const ToastCtx = createContext<ToastContextValue | null>(null);

const globalPending: ToastItem[] = [];
let globalFlush: (() => void) | null = null;

export function toast(kind: ToastKind, title: string, body?: string, durationMs?: number): string {
  const id = `t_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const item: ToastItem = { id, kind, title, body, durationMs: durationMs ?? KIND_DEFAULT_DURATION[kind] };
  globalPending.push(item);
  globalFlush?.();
  return id;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const flushRef = useRef<(() => void) | null>(null);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const flush = useCallback(() => {
    if (globalPending.length > 0) {
      setToasts((prev) => [...prev.slice(-2), ...globalPending.splice(0)]);
    }
  }, []);

  useEffect(() => {
    flushRef.current = flush;
    globalFlush = flush;
    return () => { globalFlush = null; };
  }, [flush]);

  const ctxValue: ToastContextValue = {
    toasts,
    toast: (kind, title, body, durationMs) => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const item: ToastItem = { id, kind, title, body, durationMs: durationMs ?? KIND_DEFAULT_DURATION[kind] };
      globalPending.push(item);
      flushRef.current?.();
      return id;
    },
    dismiss,
  };

  return <ToastCtx.Provider value={ctxValue}>{children}</ToastCtx.Provider>;
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be inside ToastProvider');
  return ctx;
}
