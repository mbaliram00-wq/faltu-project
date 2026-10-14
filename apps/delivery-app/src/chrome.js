/**
 * Scroll-driven chrome behaviour: when the floating tab bar collapses.
 *
 * Apple's tab bars compress on scroll-down and restore on the first upward
 * flick. The decision is pure so it is testable without a scroll view; the
 * mobile shell owns the animation that consumes it.
 */
/** Past this offset, scrolling down collapses the bar. */
export const CHROME_COLLAPSE_AT = 48;
/** An upward flick larger than this (negative delta) restores the bar. */
export const CHROME_EXPAND_DELTA = -8;
export function chromeCollapsed(nextY, lastY, collapsed) {
    const delta = nextY - lastY;
    if (delta > 0 && nextY > CHROME_COLLAPSE_AT)
        return true;
    if (delta < CHROME_EXPAND_DELTA)
        return false;
    return collapsed;
}
//# sourceMappingURL=chrome.js.map