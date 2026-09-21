/**
 * VirtualProductList — virtual scrolling for the product <ul>.
 * Renders only visible items + buffer; maintains scroll height via spacer <li>s.
 *
 * Usage:
 *   const vl = new VirtualProductList(ulElement);
 *   vl.render(items, renderFn);
 */
import type { StoreProduct } from '@faltu/api-client';

const ESTIMATED_ROW_HEIGHT = 130; // px, pre-measurement estimate
const BUFFER = 5; // extra rows above/below viewport

export class VirtualProductList {
  private ul: HTMLUListElement;
  private measured = new Map<string, number>(); // key → measured height
  private topSpacer: HTMLLIElement;
  private bottomSpacer: HTMLLIElement;
  private prevStart = -1;
  private prevEnd = -1;
  private raf = 0;
  private _items: StoreProduct[] = [];
  private _renderFn: (p: StoreProduct) => string = () => '';

  constructor(ul: HTMLUListElement) {
    this.ul = ul;
    this.topSpacer = this.makeSpacer('top');
    this.bottomSpacer = this.makeSpacer('bottom');
    this.ul.addEventListener('scroll', () => this.scheduleRender(), { passive: true });
  }

  /** Render the full list, but only mount visible items. */
  render(items: StoreProduct[], renderFn: (p: StoreProduct) => string): void {
    this._items = items;
    this._renderFn = renderFn;
    this.prevStart = -1;
    this.prevEnd = -1;
    this.renderVisible();
  }

  /** Force re-render (e.g. after cart qty change). */
  refresh(): void {
    this.prevStart = -1;
    this.prevEnd = -1;
    this.renderVisible();
  }

  /** Clear measured heights (e.g. after images load). */
  clearMeasurements(): void {
    this.measured.clear();
    this.prevStart = -1;
    this.prevEnd = -1;
  }

  private renderVisible(): void {
    const items = this._items;
    if (!items.length) {
      this.ul.innerHTML = '';
      return;
    }

    const scrollTop = this.ul.scrollTop;
    const viewportH = this.ul.clientHeight || window.innerHeight;

    // Find start index
    let start = 0;
    let acc = 0;
    for (let i = 0; i < items.length; i++) {
      const h = this.measured.get(items[i].id) ?? ESTIMATED_ROW_HEIGHT;
      if (acc + h > scrollTop) { start = i; break; }
      acc += h;
      if (i === items.length - 1) start = items.length;
    }

    // Find end index
    let end = start;
    let vis = 0;
    for (let i = start; i < items.length; i++) {
      vis += this.measured.get(items[i].id) ?? ESTIMATED_ROW_HEIGHT;
      end = i + 1;
      if (vis > viewportH) break;
    }

    // Apply buffer
    start = Math.max(0, start - BUFFER);
    end = Math.min(items.length, end + BUFFER);

    // Skip if unchanged
    if (start === this.prevStart && end === this.prevEnd) return;
    this.prevStart = start;
    this.prevEnd = end;

    // Spacer heights
    let topH = 0;
    for (let i = 0; i < start; i++) topH += this.measured.get(items[i].id) ?? ESTIMATED_ROW_HEIGHT;
    let botH = 0;
    for (let i = end; i < items.length; i++) botH += this.measured.get(items[i].id) ?? ESTIMATED_ROW_HEIGHT;

    this.topSpacer.style.height = `${topH}px`;
    this.bottomSpacer.style.height = `${botH}px`;

    // Build fragment
    const frag = document.createDocumentFragment();
    frag.appendChild(this.topSpacer);

    for (let i = start; i < end; i++) {
      const html = this._renderFn(items[i]);
      // renderProductCard returns <li>...</li>, extract inner content
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const li = tmp.firstElementChild as HTMLLIElement | null;
      if (li) {
        li.setAttribute('data-vkey', items[i].id);
        frag.appendChild(li);
        // Measure after DOM attachment
        requestAnimationFrame(() => {
          this.measured.set(items[i].id, li.getBoundingClientRect().height);
        });
      }
    }

    frag.appendChild(this.bottomSpacer);

    // Swap DOM
    this.ul.innerHTML = '';
    this.ul.appendChild(frag);
  }

  private scheduleRender(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.renderVisible();
    });
  }

  private makeSpacer(pos: 'top' | 'bottom'): HTMLLIElement {
    const li = document.createElement('li');
    li.className = `vlist-spacer vlist-spacer--${pos}`;
    li.setAttribute('aria-hidden', 'true');
    li.style.cssText = 'display:block;height:0px;list-style:none;border:none;padding:0;margin:0;pointer-events:none;';
    return li;
  }
}
