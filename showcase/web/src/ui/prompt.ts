import type { StationId } from '../contracts.js';
import { h, icon, keepFocus } from './dom.js';
import type { I18n } from './i18n.js';
import type { Progress } from './progress.js';

export interface Prompt {
  el: HTMLElement;
  /** Small "where am I" chip with the station name, shown instead of the pill on touch screens. */
  chip: HTMLElement;
  setNear(id: StationId | null): void;
  setSuppressed(suppressed: boolean): void;
  /** The station the prompt currently offers, or null when hidden. */
  current(): StationId | null;
}

/** Bouncy pill: "Press E / Tap to visit <Station>". Tapping it opens the panel. */
export function createPrompt(
  i18n: I18n,
  progress: Progress,
  open: (id: StationId) => void
): Prompt {
  const el = h('div', { class: 'prompt-wrap' });
  const chip = h('p', { class: 'place-chip', 'data-visible': 'false', role: 'status' });
  let near: StationId | null = null;
  let suppressed = false;

  const build = (): void => {
    const visible = near !== null && !suppressed;
    el.dataset.visible = String(visible);
    chip.dataset.visible = String(visible);
    if (!near) {
      el.replaceChildren();
      chip.textContent = '';
      return;
    }
    const id = near;
    const done = progress.isDone(id);
    chip.replaceChildren(icon(done ? 'check' : 'flag', 16), i18n.t(`stationNames.${id}`));
    const button = h(
      'button',
      { class: 'prompt', type: 'button', 'data-fid': 'prompt', tabindex: visible ? '0' : '-1' },
      done ? icon('check', 18) : h('kbd', {}, 'E'),
      h('span', {}, i18n.t('prompt', { station: i18n.t(`stationNames.${id}`) }))
    );
    button.addEventListener('click', () => open(id));
    el.replaceChildren(button);
    el.toggleAttribute('inert', !visible);
  };
  build();
  i18n.onChange(() => keepFocus(build));
  progress.onChange(build);

  return {
    el,
    chip,
    setNear(id) {
      near = id;
      build();
    },
    setSuppressed(value) {
      suppressed = value;
      build();
    },
    current: () => (near !== null && !suppressed ? near : null),
  };
}
