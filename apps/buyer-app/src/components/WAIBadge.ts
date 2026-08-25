/**
 * A.4 — WAIBadge component.
 * AI disclosure badge with sparkle icon and "AI suggested" micro-label.
 * Used by buyer-app (AI shopping assistant), support-agent-app (AI replies),
 * partner-app (AI enrichment).
 *
 * Visual: circular badge with sparkle outline, "AI suggested" text underneath.
 * Accessible: aria-label="AI suggested", role="status".
 * Respects prefers-reduced-motion.
 */
export interface WAIBadgeProps {
  /** Additional CSS classes */
  className?: string;
  /** ARIA label fallback (default: "AI suggested") */
  'aria-label'?: string;
}

/**
 * WAIBadge — AI disclosure badge.
 * Renders a div with sparkle SVG and "AI suggested" text.
 */
export function WAIBadge(props?: WAIBadgeProps) {
  const { className, 'aria-label': ariaLabel = 'AI suggested' } = props || {};
  const label = ariaLabel;
  const svgSparkle =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="10" />' +
    '<polygon points="8 12 12 16 16 12 12 8" />' +
    '<path d="M12 2a4 4 0 0 1 4 4v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a4 4 0 0 1 4-4z" />' +
    '</svg>';
  return {
    tag: 'div',
    role: 'status',
    'aria-label': label,
    className: className,
    children: [svgSparkle, ' AI suggested'],
  };
}

export default WAIBadge;
export type { WAIBadge as WAIBadgeType };
