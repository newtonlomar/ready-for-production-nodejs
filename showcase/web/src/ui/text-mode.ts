import { format, h } from './dom.js';
import { STATIONS } from './progress.js';
import { createStationView, type StationDeps, type StationView } from './station-view.js';

export interface TextMode {
  el: HTMLElement;
  /** (Re)builds the list in the current language. Stops render their live demos lazily when scrolled near. */
  render(): void;
  teardown(): void;
}

/** Accessible, ordered list of every stop with its panel inline. Visible only when html[data-webgl="off"]. */
export function createTextMode(deps: StationDeps): TextMode {
  const el = h('main', { class: 'text-mode', id: 'text-mode', tabindex: '-1' });
  let views: StationView[] = [];
  let observer: IntersectionObserver | null = null;

  const teardown = (): void => {
    observer?.disconnect();
    observer = null;
    for (const view of views) view.dispose();
    views = [];
  };

  const render = (): void => {
    teardown();
    const { t } = deps.i18n;
    const total = STATIONS.length;
    const list = h('ol', { class: 'stop-list' });
    const mount = (slot: HTMLElement, index: number): void => {
      const station = STATIONS[index];
      if (!station) return;
      const view = createStationView(deps, station.id, 3, { howOpen: true });
      views.push(view);
      slot.replaceChildren(view.el);
    };

    const slots: HTMLElement[] = STATIONS.map((station, index) => {
      const slot = h('div', { class: 'stop-slot' });
      slot.dataset.index = String(index);
      list.append(
        h(
          'li',
          { class: 'stop-item', id: `stop-${station.id}` },
          h('p', { class: 'stop-count' }, format(t('textMode.stop'), { n: index + 1, total })),
          h('div', { class: 'stop-card' }, slot)
        )
      );
      return slot;
    });

    el.replaceChildren(
      h(
        'div',
        { class: 'text-mode-inner' },
        h('h2', {}, t('textMode.title')),
        h('p', { class: 'pitch' }, t('textMode.intro')),
        list
      )
    );

    if (typeof IntersectionObserver === 'undefined') {
      slots.forEach(mount);
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const slot = entry.target as HTMLElement;
          observer?.unobserve(slot);
          mount(slot, Number(slot.dataset.index));
        }
      },
      { rootMargin: '400px 0px' }
    );
    for (const slot of slots) observer.observe(slot);
  };

  return { el, render, teardown };
}
