import { h } from '../dom.js';

/** Wraps a horizontally scrollable block and shows a fade on the right edge while there is more to see. */
export function withScrollFade(scroller: HTMLElement): HTMLElement {
  const wrap = h('div', { class: 'scroll-fade', 'data-more': 'false' }, scroller);
  const update = (): void => {
    const max = scroller.scrollWidth - scroller.clientWidth;
    wrap.dataset.more = String(max > 1 && scroller.scrollLeft < max - 1);
  };
  scroller.addEventListener('scroll', update, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(scroller);
  return wrap;
}
