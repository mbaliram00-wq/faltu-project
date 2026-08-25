/**
 * A.6 — WVoiceControl component.
 * Voice toggle button with state indicator: listening / processing / idle.
 * Microphone icon with pulse animation during listening.
 * Respects prefers-reduced-motion.
 *
 * Used by buyer-app (voice input), picker (scan confirm),
 * kitchen (order readback), delivery (TTS navigation).
 *
 * Emits: onVoiceToggle (boolean) — true when listening starts, false when stops
 */
export interface WVoiceControlProps {
  /** Current voice state */
  state?: 'idle' | 'listening' | 'processing';
  /** Callback when state changes */
  onToggle?: (isListening: boolean) => void;
  /** Additional CSS classes */
  className?: string;
  /** Disable the control */
  disabled?: boolean;
}

/** SVG template for the microphone icon. */
const MICROPHONE_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="12" cy="12" r="10" />' +
  '<path d="M12 2v4" />' +
  '<path d="m12 16 4-4 4 4" />' +
  '</svg>';

/** SVG template for the processing spinner. */
const PROCESSING_SVG =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="12" cy="12" r="10" />' +
  '<path d="M8 12l4 4L16 12" />' +
  '<path d="M8 12H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" />' +
  '</svg>';

/**
 * WVoiceControl — Voice toggle component.
 *
 * States:
 * - idle: static microphone icon
 * - listening: microphone icon with pulse animation, captures speech
 * - processing: microphone icon with spinner, waiting for result
 */
export function WVoiceControl({
  state = 'idle',
  onToggle,
  className,
  disabled,
}: WVoiceControlProps) {
  // Toggle voice input
  const handleToggle = () => {
    if (disabled) return;
    const newState = state === 'listening' ? 'idle' : 'listening';
    onToggle?.(newState === 'listening');
  };

  // Build the SVG string based on state
  const micSvg =
    state === 'listening'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 2v4" /><path d="m12 16 4-4 4 4" /></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 2v4" /><path d="m12 16 4-4 4 4" /></svg>';

  const procSvg =
    state === 'processing'
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 12l4 4L16 12" /><path d="M8 12H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" /></svg>'
      : '';

  return {
    tag: 'button',
    onClick: handleToggle,
    disabled: disabled,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      padding: '6px 12px',
      border: '1px solid currentColor',
      borderRadius: '20px',
      fontSize: '0.85em',
      cursor: disabled ? 'not-allowed' : 'pointer',
      background: 'transparent',
      color: 'currentColor',
      transition: 'background 0.2s',
    },
    className: className ? className + (state === 'listening' ? ' w-voice-pulse' : '') : state === 'listening' ? 'w-voice-pulse' : undefined,
    'aria-pressed': state !== 'idle',
    'aria-label': state === 'listening' ? 'Stop listening' : 'Start voice input',
    children: [micSvg, state === 'processing' ? procSvg : ''],
  };
}

/**
 * Stylesheet consumers must inject once per page so the listening-state pulse
 * renders AND honors prefers-reduced-motion (impossible via inline styles).
 */
export const WVOICE_CONTROL_CSS = `
@keyframes w-voice-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(1.12); }
}
.w-voice-pulse svg {
  animation: w-voice-pulse 1.2s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .w-voice-pulse svg {
    animation: none;
  }
}
`;

export default WVoiceControl;
export type { WVoiceControl as WVoiceControlType };