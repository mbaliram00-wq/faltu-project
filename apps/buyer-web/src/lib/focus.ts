/**
 * Focus management: trap focus inside an overlay, escape-to-close, scrim click.
 * Used by confirm dialog, inline form, and checkout modal.
 * ponytail: one shared handler instead of three copy-paste keydown listeners.
 */

export function trapFocus(overlay: HTMLElement): () => void {
  const previous = document.activeElement as HTMLElement | null;
  const sel = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  function handler(e: KeyboardEvent) {
    if (e.key === 'Escape') { cleanup(); overlay.remove(); return; }
    if (e.key !== 'Tab') return;
    const focusable = overlay.querySelectorAll<HTMLElement>(sel);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last?.focus(); } }
    else { if (document.activeElement === last) { e.preventDefault(); first?.focus(); } }
  }
  function cleanup() { overlay.removeEventListener('keydown', handler); previous?.focus(); }
  overlay.addEventListener('keydown', handler);
  overlay.querySelector<HTMLElement>(sel)?.focus();
  return cleanup;
}
