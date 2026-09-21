import { useEffect, useState } from 'react';
import { useStore } from '../state/store';

/**
 * React wrapper for the existing toast system in lib/toast.ts.
 * The vanilla toast system manages its own DOM (toast-container).
 * This component syncs the status message to the shared store
 * and provides a React-readable status bar.
 */
export function ToastHost() {
  const statusMsg = useStore((s) => s.statusMsg);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!statusMsg) { setVisible(false); return; }
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(t);
  }, [statusMsg]);

  // The vanilla toast system (lib/toast.ts) handles its own DOM rendering.
  // This component only provides a React-readable status for components
  // that need to react to status changes (e.g., showing/hiding spinners).
  return null;
}
