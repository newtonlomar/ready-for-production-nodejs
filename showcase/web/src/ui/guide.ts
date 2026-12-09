import type { StationId, ZoneId } from '../contracts.js';
import { format, h, icon } from './dom.js';
import type { I18n } from './i18n.js';

export interface Guide {
  el: HTMLElement;
  /** Shows "Still to finish: ..." for the stops that keep the barrier of `zone` closed. */
  show(zone: ZoneId, pending: readonly StationId[]): void;
  hide(): void;
  isShown(): boolean;
}

export interface GuideDeps {
  i18n: I18n;
  /** Opens (or scrolls to) a stop. */
  goTo(id: StationId): void;
  /** Glows the progress dot of the zone while the visitor looks for the pending stops. */
  hintZone(zone: ZoneId | null): void;
}

const HINT_MS = 8000;

/** Friendly card shown when the car stops at a closed barrier: names what is missing and where to go. */
export function createGuide({ i18n, goTo, hintZone }: GuideDeps): Guide {
  const el = h('aside', {
    class: 'guide',
    'data-visible': 'false',
    role: 'status',
    'aria-live': 'polite',
  });
  el.hidden = true;
  let current: { zone: ZoneId; pending: readonly StationId[] } | null = null;
  let expanded = false;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  const names = (ids: readonly StationId[]): string =>
    ids.map((id) => i18n.t(`stationNames.${id}`)).join(', ');

  function build(): void {
    if (!current) return;
    const { zone, pending } = current;
    const actions = h(
      'div',
      { class: 'guide-actions' },
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          onclick: () => {
            expanded = true;
            hintZone(zone);
            clearTimeout(hintTimer);
            hintTimer = setTimeout(() => hintZone(null), HINT_MS);
            build();
          },
        },
        icon('flag', 16),
        i18n.t('guide.show')
      ),
      h(
        'button',
        { class: 'btn btn-ghost', type: 'button', onclick: () => hide() },
        i18n.t('guide.dismiss')
      )
    );
    const stops = expanded ? list(pending) : null;
    el.replaceChildren(
      h('p', { class: 'guide-title' }, format(i18n.t('guide.title'), { stations: names(pending) })),
      h('p', { class: 'guide-hint' }, i18n.t('guide.hint')),
      ...(stops ? [stops] : []),
      actions
    );
  }

  function list(pending: readonly StationId[]): HTMLElement {
    return h(
      'ul',
      { class: 'guide-stops' },
      ...pending.map((id) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => {
                hide();
                goTo(id);
              },
            },
            format(i18n.t('guide.open'), { station: i18n.t(`stationNames.${id}`) })
          )
        )
      )
    );
  }

  function hide(): void {
    if (el.hidden) return;
    current = null;
    expanded = false;
    clearTimeout(hintTimer);
    hintZone(null);
    el.dataset.visible = 'false';
    el.hidden = true;
  }

  i18n.onChange(build);

  return {
    el,
    show(zone, pending) {
      if (pending.length === 0) return hide();
      const changed =
        !current || current.zone !== zone || current.pending.join() !== pending.join();
      current = { zone, pending };
      if (changed) expanded = false;
      build();
      el.hidden = false;
      requestAnimationFrame(() => (el.dataset.visible = 'true'));
    },
    hide,
    isShown: () => !el.hidden,
  };
}
