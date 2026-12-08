import type { StationId, WorldApi } from '../contracts.js';
import type { ApiClient } from './api.js';
import { h, icon } from './dom.js';
import type { I18n } from './i18n.js';
import type { StationText } from './locales/en.js';
import { zoneOf, type Progress } from './progress.js';
import { createStationModule } from './stations/index.js';

export interface StationDeps {
  world: WorldApi;
  i18n: I18n;
  api: ApiClient;
  progress: Progress;
}

export interface StationView {
  el: HTMLElement;
  /** Heading element, so callers can move focus to it. */
  heading: HTMLElement;
  dispose(): void;
}

function textFor(deps: StationDeps, id: StationId): StationText | null {
  const table = deps.i18n.messages().stations as Record<string, StationText | undefined>;
  return table[id] ?? null;
}

/**
 * Builds the full content of a stop: zone chip, title, tools, "What it is", live demo,
 * "How it works here" and "Read more". Shared by the slide-in panel and by text mode.
 */
export function createStationView(
  deps: StationDeps,
  id: StationId,
  headingLevel: 2 | 3,
  options: { howOpen?: boolean } = {}
): StationView {
  const { i18n, progress, world, api } = deps;
  const { t } = i18n;
  const messages = i18n.messages();
  const text = textFor(deps, id);
  const module = text ? createStationModule(id) : null;
  const zone = zoneOf(id);

  const badge = h('span', { class: 'done-badge' });
  const paintBadge = (): void => {
    const done = progress.isDone(id);
    badge.dataset.done = String(done);
    badge.replaceChildren(
      ...(done ? [icon('check', 14)] : []),
      done ? t('panel.done') : t('panel.todo')
    );
  };
  paintBadge();
  const offProgress = progress.onChange(paintBadge);

  const heading = h(
    `h${headingLevel}` as 'h2' | 'h3',
    { class: 'station-title', tabindex: '-1' },
    t(`stationNames.${id}`)
  );
  const head = h(
    'header',
    { class: 'station-head' },
    h(
      'div',
      { class: 'station-meta' },
      h('span', { class: `chip chip-zone zone-${zone}` }, icon('flag', 14), t(`zones.${zone}`)),
      badge
    ),
    heading,
    text
      ? h(
          'ul',
          { class: 'tool-chips', 'aria-label': t('panel.tools') },
          ...text.tools.map((tool) => h('li', { class: 'chip' }, tool))
        )
      : null
  );

  const el = h('article', { class: 'station', 'data-station': id }, head);
  const sub = headingLevel === 2 ? 'h3' : 'h4';

  if (!text) {
    el.append(
      h(
        'section',
        { class: 'soon' },
        icon('cube', 28),
        h('p', { class: 'soon-title' }, t('panel.soonTitle')),
        h('p', {}, t('panel.soonText'))
      )
    );
    return { el, heading, dispose: offProgress };
  }

  const demo = h('div', { class: 'demo' });
  el.append(
    h(
      'section',
      { class: 'block' },
      h(sub, {}, t('panel.whatItIs')),
      h('p', { class: 'what' }, text.what)
    ),
    h('section', { class: 'block' }, h(sub, {}, t('panel.liveDemo')), demo)
  );

  const how = h(
    'details',
    { class: 'how' },
    h('summary', {}, h('span', {}, t('panel.howItWorks')), icon('chevron', 18))
  );
  how.open = options.howOpen ?? false;
  how.append(h('ul', {}, ...text.how.map((line) => h('li', {}, line))));
  el.append(how);

  if (module && module.links.length > 0) {
    el.append(
      h(
        'nav',
        { class: 'block read-more', 'aria-label': t('panel.readMore') },
        h(sub, {}, t('panel.readMore')),
        h(
          'ul',
          {},
          ...module.links.map((link) =>
            h(
              'li',
              {},
              h(
                'a',
                { href: link.href, target: '_blank', rel: 'noopener', class: 'link' },
                t(`links.${link.labelKey}`),
                icon('external', 14)
              )
            )
          )
        )
      )
    );
  }

  if (module) {
    demo.append(h('p', { class: 'muted' }, t('panel.loading')));
    const host = h('div', { class: 'demo-body' });
    const context = {
      t,
      messages,
      api,
      complete: () => progress.complete(id),
      celebrate: (name: string) => world.playStationAnimation(id, name),
    };
    // Render into a detached host so a slow demo never shows a half-built state.
    Promise.resolve()
      .then(() => module.render(host, context))
      .then(() => demo.replaceChildren(host))
      .catch(() => demo.replaceChildren(h('p', { class: 'error-text' }, t('panel.demoFailed'))));
  }

  return {
    el,
    heading,
    dispose() {
      offProgress();
      module?.dispose?.();
    },
  };
}
