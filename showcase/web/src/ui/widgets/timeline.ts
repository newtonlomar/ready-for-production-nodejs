import { h, icon } from '../dom.js';
import type { Translate } from '../i18n.js';

export type StepState = 'pending' | 'active' | 'done' | 'error';

export interface Timeline {
  el: HTMLOListElement;
  setState(index: number, state: StepState): void;
  reset(): void;
}

/** Ordered step list: spinner while active, checkmark when done. */
export function createTimeline(steps: readonly string[], t: Translate): Timeline {
  const items = steps.map((label) => {
    const marker = h('span', { class: 'step-marker' });
    const status = h('span', { class: 'sr-only' });
    const li = h(
      'li',
      { class: 'step', 'data-state': 'pending' },
      marker,
      h('span', {}, label),
      status
    );
    return { li, marker, status };
  });
  const el = h('ol', { class: 'timeline' }, ...items.map((item) => item.li));

  function setState(index: number, state: StepState): void {
    const item = items[index];
    if (!item) return;
    item.li.dataset.state = state;
    item.marker.replaceChildren(
      ...(state === 'active'
        ? [h('span', { class: 'spinner' })]
        : state === 'done'
          ? [icon('check', 14)]
          : state === 'error'
            ? [icon('close', 14)]
            : [])
    );
    item.status.textContent = ` (${t(`timeline.${state}`)})`;
  }

  function reset(): void {
    items.forEach((_, index) => setState(index, 'pending'));
  }
  reset();

  return { el, setState, reset };
}
