import type { StationId, WorldApi } from '../contracts.js';
import type { ApiClient } from './api.js';
import { format, h, icon } from './dom.js';
import type { I18n } from './i18n.js';
import type { StationText } from './locales/en.js';
import { STUBBED, ZONES, zoneOf, type Progress } from './progress.js';
import { watchCues } from './cue.js';
import { createStationModule } from './stations/index.js';
import type { Services } from './stations/types.js';

export interface StationDeps {
  world: WorldApi;
  i18n: I18n;
  api: ApiClient;
  progress: Progress;
  services: Services;
  /** Brings the visitor to another stop (opens its panel, or scrolls to it in text mode). */
  goTo(id: StationId): void;
}

export interface StationView {
  el: HTMLElement;
  /** Heading element, so callers can move focus to it. */
  heading: HTMLElement;
  dispose(): void;
}

function soonTopic(deps: StationDeps, id: StationId): string {
  const table = deps.i18n.messages().soon as Record<string, string | undefined>;
  return table[id] ?? '';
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
  const el = h('article', { class: 'station', 'data-station': id });
  const zone = zoneOf(id);
  let wasLocked = deps.progress.blockingStop(zone) !== null;
  let inner = buildStation(deps, id, headingLevel, options, el);
  const view: StationView = {
    el,
    heading: inner.heading,
    dispose() {
      offLock();
      inner.dispose();
    },
  };
  // A locked stop unlocks live (text mode lets visitors open any stop early).
  const offLock = deps.progress.onChange(() => {
    const locked = deps.progress.blockingStop(zone) !== null;
    if (wasLocked && !locked) {
      inner.dispose();
      inner = buildStation(deps, id, headingLevel, options, el);
      view.heading = inner.heading;
    }
    wasLocked = locked;
  });
  return view;
}

function buildStation(
  deps: StationDeps,
  id: StationId,
  headingLevel: 2 | 3,
  options: { howOpen?: boolean },
  el: HTMLElement
): StationView {
  const { i18n, progress, world, api } = deps;
  const { t } = i18n;
  const messages = i18n.messages();
  const text = textFor(deps, id);
  const zone = zoneOf(id);
  // Stubbed stops only say "coming soon": a lock would be a dead end.
  const blocker = STUBBED.has(id) ? null : progress.blockingStop(zone);
  const module = text && blocker === null ? createStationModule(id) : null;

  const badge = h('span', { class: 'done-badge' });
  const paintBadge = (): void => {
    const done = progress.isDone(id);
    badge.dataset.done = String(done);
    badge.replaceChildren(
      ...(done ? [icon('check', 14)] : []),
      done ? t('panel.done') : t('panel.todo')
    );
  };
  badge.hidden = STUBBED.has(id);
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

  el.replaceChildren(head);
  const sub = headingLevel === 2 ? 'h3' : 'h4';

  if (blocker !== null) {
    const previous = ZONES[ZONES.indexOf(zone) - 1] ?? 'entrance';
    const pending = progress.pendingIn(previous);
    const names = { zone: t(`zones.${previous}`), station: t(`stationNames.${blocker}`) };
    el.append(
      h(
        'section',
        { class: 'soon locked' },
        icon('lock', 28),
        h('p', { class: 'soon-title' }, format(t('panel.lockedTitle'), names)),
        h('p', {}, format(t('panel.lockedText'), names)),
        pending.length > 1
          ? h(
              'p',
              { class: 'soon-learn' },
              format(t('guide.title'), {
                stations: pending.map((s) => t(`stationNames.${s}`)).join(', '),
              })
            )
          : null,
        h(
          'button',
          { class: 'btn btn-primary', type: 'button', onclick: () => deps.goTo(blocker) },
          format(t('panel.lockedGo'), names)
        )
      )
    );
    return { el, heading, dispose: offProgress };
  }

  if (!text) {
    el.append(
      h(
        'section',
        { class: 'soon' },
        icon('cube', 28),
        h('p', { class: 'soon-title' }, t('panel.soonTitle')),
        h('p', {}, t('panel.soonText')),
        h('p', { class: 'soon-learn' }, t('panel.soonLearn'), soonTopic(deps, id))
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

  let stopCues: (() => void) | undefined;
  if (module) {
    demo.append(h('p', { class: 'muted' }, t('panel.loading')));
    const host = h('div', { class: 'demo-body' });
    const context = {
      services: deps.services,
      t,
      messages,
      api,
      complete: () => progress.complete(id),
      celebrate: (name: string) => world.playStationAnimation(id, name),
    };
    stopCues = watchCues(host);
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
      stopCues?.();
      module?.dispose?.();
    },
  };
}
