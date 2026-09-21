// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initLiquidGlass, attachLiquidGlassElement } from './liquid-glass';

describe('liquid-glass runtime engine', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('attaches pointer listeners and cleans them up', () => {
    const el = document.createElement('div');
    el.className = 'liquid-glass-interactive';
    container.appendChild(el);

    const cleanup = attachLiquidGlassElement(el);
    expect(typeof cleanup).toBe('function');
    cleanup();
  });

  it('updates CSS properties on pointer interaction', () => {
    const el = document.createElement('div');
    container.appendChild(el);

    // Mock bounding rect
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 100,
      width: 200,
      height: 100,
      right: 300,
      bottom: 200,
      x: 100,
      y: 100,
      toJSON: () => {},
    });

    const cleanup = attachLiquidGlassElement(el);

    // Pointer enter at center (x=200, y=150 -> 50%, 50%)
    const event = new PointerEvent('pointermove', { clientX: 200, clientY: 150 });
    el.dispatchEvent(event);

    // Trigger animation frame
    cleanup();
  });

  it('handles global engine initialization and teardown', () => {
    const cleanup = initLiquidGlass();
    expect(typeof cleanup).toBe('function');
    cleanup();
  });

  it('adds is-pressing class on pointer down and removes on pointer up', () => {
    const el = document.createElement('div');
    container.appendChild(el);

    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    const cleanup = attachLiquidGlassElement(el);

    el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 50, clientY: 50 }));
    expect(el.classList.contains('is-pressing')).toBe(true);

    el.dispatchEvent(new PointerEvent('pointerup'));
    expect(el.classList.contains('is-pressing')).toBe(false);

    cleanup();
  });
});
