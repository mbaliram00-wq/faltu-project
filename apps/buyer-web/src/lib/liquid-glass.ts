/**
 * Apple Liquid Glass Runtime Engine
 *
 * Implements real-time optical behaviors of Apple Liquid Glass:
 * 1. Dynamic Cursor Ray-Tracing: Computes live specular coordinates (--mouse-x, --mouse-y)
 *    and chamfer rim highlights on interactive glass elements.
 * 2. Fluid Surface Tension & Tactile Press Physics: Pools reflection at touchpoints and
 *    applies spring-damped deformation (scale + localized indentation).
 * 3. 3D Spatial Deflection: Subtly tilts elevated glass cards toward the pointer.
 * 4. Accessibility & Battery Optimization:
 *    - Throttled via requestAnimationFrame (no jank, 60/120fps).
 *    - Gracefully halts on prefers-reduced-motion.
 *    - Passive event listeners with active cleanup.
 */

import { useEffect, type RefObject } from 'react';

export interface LiquidGlassOptions {
  enableTilt?: boolean;
  maxTiltDeg?: number;
  specularRadiusPx?: number;
}

const DEFAULT_OPTIONS: Required<LiquidGlassOptions> = {
  enableTilt: true,
  maxTiltDeg: 4,
  specularRadiusPx: 160,
};

let isGlobalEngineActive = false;
let globalCleanup: (() => void) | null = null;

function checkReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Attaches dynamic liquid glass lighting and spring physics to a single element.
 */
export function attachLiquidGlassElement(
  element: HTMLElement,
  options: LiquidGlassOptions = {}
): () => void {
  if (!element || typeof window === 'undefined') return () => {};

  const opts = { ...DEFAULT_OPTIONS, ...options };
  let rafId: number | null = null;
  let isHovered = false;

  const onPointerEnter = (e: PointerEvent) => {
    isHovered = true;
    updateCoordinates(e);
  };

  const updateCoordinates = (e: PointerEvent) => {
    if (checkReducedMotion()) return;

    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pctX = Math.max(0, Math.min(100, (px / rect.width) * 100));
      const pctY = Math.max(0, Math.min(100, (py / rect.height) * 100));

      element.style.setProperty('--mouse-x', `${pctX.toFixed(1)}%`);
      element.style.setProperty('--mouse-y', `${pctY.toFixed(1)}%`);
      element.style.setProperty('--mouse-px', `${px.toFixed(0)}px`);
      element.style.setProperty('--mouse-py', `${py.toFixed(0)}px`);

      if (opts.enableTilt && !checkReducedMotion()) {
        const tiltX = (((py / rect.height) - 0.5) * -opts.maxTiltDeg).toFixed(2);
        const tiltY = (((px / rect.width) - 0.5) * opts.maxTiltDeg).toFixed(2);
        element.style.setProperty('--tilt-x', `${tiltX}deg`);
        element.style.setProperty('--tilt-y', `${tiltY}deg`);
      }
    });
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isHovered) isHovered = true;
    updateCoordinates(e);
  };

  const onPointerDown = (e: PointerEvent) => {
    const rect = element.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const pctX = ((px / rect.width) * 100).toFixed(1);
    const pctY = ((py / rect.height) * 100).toFixed(1);

    element.classList.add('is-pressing');
    element.style.setProperty('--press-x', `${pctX}%`);
    element.style.setProperty('--press-y', `${pctY}%`);
  };

  const onPointerUpOrCancel = () => {
    element.classList.remove('is-pressing');
  };

  const onPointerLeave = () => {
    isHovered = false;
    element.classList.remove('is-pressing');
    if (rafId !== null) cancelAnimationFrame(rafId);

    // Smoothly reset specular highlights to center/top
    element.style.setProperty('--mouse-x', '50%');
    element.style.setProperty('--mouse-y', '0%');
    element.style.setProperty('--tilt-x', '0deg');
    element.style.setProperty('--tilt-y', '0deg');
  };

  element.addEventListener('pointerenter', onPointerEnter, { passive: true });
  element.addEventListener('pointermove', onPointerMove, { passive: true });
  element.addEventListener('pointerdown', onPointerDown, { passive: true });
  element.addEventListener('pointerup', onPointerUpOrCancel, { passive: true });
  element.addEventListener('pointercancel', onPointerUpOrCancel, { passive: true });
  element.addEventListener('pointerleave', onPointerLeave, { passive: true });

  return () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    element.removeEventListener('pointerenter', onPointerEnter);
    element.removeEventListener('pointermove', onPointerMove);
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('pointerup', onPointerUpOrCancel);
    element.removeEventListener('pointercancel', onPointerUpOrCancel);
    element.removeEventListener('pointerleave', onPointerLeave);
  };
}

/**
 * Initializes global pointer event delegation for all `.liquid-glass-interactive`
 * and dynamically rendered cards/chips/buttons.
 */
export function initLiquidGlass(): () => void {
  if (typeof window === 'undefined' || isGlobalEngineActive) {
    return globalCleanup ?? (() => {});
  }

  isGlobalEngineActive = true;
  let rafId: number | null = null;

  // Viewport-wide ambient pointer tracking for floating nav and background mesh
  const onGlobalPointerMove = (e: PointerEvent) => {
    if (checkReducedMotion()) return;

    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const vx = ((e.clientX / vw) * 100).toFixed(1);
      const vy = ((e.clientY / vh) * 100).toFixed(1);

      document.documentElement.style.setProperty('--pointer-vw-x', `${vx}%`);
      document.documentElement.style.setProperty('--pointer-vw-y', `${vy}%`);

      // Find if we are currently hovering an interactive glass element
      const target = (e.target as HTMLElement | null)?.closest?.(
        '.liquid-glass-interactive, .card-interactive, .product-row, .restaurant-card, .category-chip, .liquid-glass-button, .liquid-glass-nav, .floating-cart-bar'
      ) as HTMLElement | null;

      if (target) {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          const pctX = Math.max(0, Math.min(100, (px / rect.width) * 100)).toFixed(1);
          const pctY = Math.max(0, Math.min(100, (py / rect.height) * 100)).toFixed(1);

          target.style.setProperty('--mouse-x', `${pctX}%`);
          target.style.setProperty('--mouse-y', `${pctY}%`);
        }
      }
    });
  };

  window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });

  globalCleanup = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onGlobalPointerMove);
    isGlobalEngineActive = false;
    globalCleanup = null;
  };

  return globalCleanup;
}

/**
 * React hook to bind Liquid Glass ray-tracing to a React component.
 */
export function useLiquidGlass(
  ref: RefObject<HTMLElement | null>,
  options?: LiquidGlassOptions
): void {
  useEffect(() => {
    if (!ref.current) return;
    const cleanup = attachLiquidGlassElement(ref.current, options);
    return cleanup;
  }, [ref, options]);
}
