import type { WorldApi } from '../contracts.js';
import { format, h, icon, keepFocus } from './dom.js';
import type { I18n } from './i18n.js';
import { STATIONS, ZONES, type Progress } from './progress.js';
import { readStorage, writeStorage } from './storage.js';

export const CAR_COLORS = [
  { id: 'coral', hex: '#ff8a7a' },
  { id: 'butter', hex: '#ffd36e' },
  { id: 'mint', hex: '#7fd8b2' },
  { id: 'sky', hex: '#7bbfff' },
  { id: 'lilac', hex: '#b99cff' },
  { id: 'bubblegum', hex: '#ff9fd0' },
] as const;

const COLOR_KEY = 'color';

export interface HudDeps {
  world: WorldApi;
  i18n: I18n;
  progress: Progress;
  isTextMode(): boolean;
  setTextMode(on: boolean): void;
}

export interface Hud {
  el: HTMLElement;
  /** Re-reads progress, language and text-mode state. */
  refresh(): void;
  /** Applies the stored car color to the world. */
  restoreColor(): void;
  color(): string;
  /** Sets the color from outside (the server is the source of truth for a saved locker). */
  setColor(hex: string): void;
  /** Fires when the visitor picks a color in the HUD. */
  onColor(listener: (hex: string) => void): () => void;
}

export function createHud(deps: HudDeps): Hud {
  const { world, i18n, progress } = deps;
  const el = h('header', { class: 'hud' });
  const colorListeners = new Set<(hex: string) => void>();
  let color = readStorage(COLOR_KEY) ?? CAR_COLORS[0].hex;
  if (!/^#[0-9a-f]{6}$/.test(color)) color = CAR_COLORS[0].hex;

  const build = (): void => {
    const { t } = i18n;
    const totals = progress.totals();

    const zoneDots = h(
      'ol',
      { class: 'zone-dots', 'aria-label': t('hud.zones') },
      ...ZONES.map((zone) => {
        const { done, total } = progress.zoneTotals(zone);
        const state = done === total ? 'done' : done > 0 ? 'part' : 'todo';
        const label = format(t('hud.zoneTitle'), { zone: t(`zones.${zone}`), done, total });
        return h(
          'li',
          { class: 'zone-dot', 'data-state': state, title: label },
          h('span', { class: 'sr-only' }, label)
        );
      })
    );

    const lang = h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': t('hud.language') },
      ...(['en', 'pt-BR'] as const).map((code) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            lang: code,
            'aria-pressed': String(i18n.locale === code),
            'data-fid': `lang-${code}`,
            onclick: () => i18n.setLocale(code),
          },
          code === 'en' ? 'EN' : 'PT'
        )
      )
    );

    const sound = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-disabled': 'true',
        'aria-label': t('hud.sound'),
        title: t('hud.sound'),
        'data-fid': 'sound',
      },
      icon('soundOff', 20)
    );

    const textMode = h(
      'button',
      {
        class: 'pill-btn',
        type: 'button',
        'aria-pressed': String(deps.isTextMode()),
        title: t('hud.textModeHelp'),
        'data-fid': 'textmode',
        onclick: () => deps.setTextMode(!deps.isTextMode()),
      },
      icon('list', 18),
      h('span', {}, t('hud.textMode'))
    );

    const left = h(
      'section',
      { class: 'hud-card hud-main' },
      h(
        'div',
        { class: 'brand' },
        h('span', { class: 'brand-badge' }, icon('wheel', 24)),
        h('h1', {}, t('brand'))
      ),
      h(
        'div',
        { class: 'progress' },
        zoneDots,
        h('p', { class: 'progress-count', 'aria-live': 'polite' }, format(t('hud.stops'), totals))
      ),
      h('div', { class: 'hud-controls' }, lang, sound, textMode)
    );

    const swatches = CAR_COLORS.map((entry) => {
      const button = h('button', {
        class: 'swatch',
        type: 'button',
        'aria-pressed': String(entry.hex === color),
        'aria-label': t(`hud.colors.${entry.id}`),
        title: t(`hud.colors.${entry.id}`),
        'data-fid': `swatch-${entry.id}`,
        onclick: () => {
          color = entry.hex;
          writeStorage(COLOR_KEY, color);
          world.setCarColor(color);
          keepFocus(build);
        },
      });
      button.style.setProperty('--swatch', entry.hex);
      return button;
    });
    const right = h(
      'section',
      { class: 'hud-card hud-color', 'aria-label': t('hud.carColor') },
      h('p', { class: 'hud-color-label' }, t('hud.carColor')),
      h('div', { class: 'swatches' }, ...swatches)
    );

    el.replaceChildren(left, right);
    el.dataset.stops = String(STATIONS.length);
  };
  build();

  i18n.onChange(() => keepFocus(build));
  progress.onChange(() => {
    keepFocus(build);
    el.querySelector('.progress')?.classList.add('bump');
    setTimeout(() => el.querySelector('.progress')?.classList.remove('bump'), 700);
  });

  return {
    el,
    refresh: () => keepFocus(build),
    restoreColor: () => world.setCarColor(color),
    color: () => color,
    setColor(hex) {
      color = hex;
      writeStorage(COLOR_KEY, hex);
      world.setCarColor(hex);
      keepFocus(build);
      for (const listener of colorListeners) listener(hex);
    },
    onColor(listener) {
      colorListeners.add(listener);
      return () => colorListeners.delete(listener);
    },
  };
}
