import { h, icon, keepFocus } from './dom.js';
import type { I18n } from './i18n.js';
import { readStorage, writeStorage } from './storage.js';

const WELCOMED_KEY = 'welcomed';

export interface Welcome {
  el: HTMLElement;
  isOpen(): boolean;
  /** Shows the card unless this visitor already pressed Start. */
  showIfFirstVisit(): void;
  onToggle(listener: (open: boolean) => void): void;
}

export function createWelcome(i18n: I18n): Welcome {
  const el = h('div', { class: 'welcome', 'data-open': 'false', hidden: true });
  const listeners: ((open: boolean) => void)[] = [];
  let open = false;

  const build = (): void => {
    const { t } = i18n;
    const row = (
      name: 'wheel' | 'flag' | 'cube',
      title: string,
      text: string,
      tone: string
    ): HTMLElement =>
      h(
        'li',
        { class: 'how-row' },
        h('span', { class: `how-icon tone-${tone}` }, icon(name, 22)),
        h('div', {}, h('p', { class: 'how-title' }, title), h('p', { class: 'how-text' }, text))
      );
    const start = h(
      'button',
      { class: 'btn btn-primary btn-big', type: 'button', 'data-fid': 'start' },
      t('welcome.start')
    );
    start.addEventListener('click', () => setOpen(false));
    el.replaceChildren(
      h(
        'div',
        {
          class: 'welcome-card',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'welcome-title',
        },
        h('span', { class: 'welcome-badge' }, icon('wheel', 40)),
        h('h2', { id: 'welcome-title' }, t('welcome.title')),
        h('p', { class: 'pitch' }, t('welcome.pitch')),
        h(
          'ul',
          { class: 'how-list', 'aria-label': t('welcome.controlsTitle') },
          row('wheel', t('welcome.drive'), t('welcome.driveKeys'), 'sky'),
          row('flag', t('welcome.interact'), t('welcome.interactKeys'), 'butter'),
          row('cube', t('welcome.real'), t('welcome.realText'), 'mint')
        ),
        start
      )
    );
  };
  build();
  i18n.onChange(() => keepFocus(build));

  function setOpen(next: boolean): void {
    if (next === open) return;
    open = next;
    el.hidden = !next;
    el.dataset.open = String(next);
    if (next) {
      el.querySelector<HTMLElement>('[data-fid="start"]')?.focus();
    } else {
      writeStorage(WELCOMED_KEY, '1');
    }
    for (const listener of listeners) listener(next);
  }

  // Keep Tab inside the dialog: it is modal.
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
    if (event.key === 'Tab') {
      event.preventDefault();
      el.querySelector<HTMLElement>('[data-fid="start"]')?.focus();
    }
  });

  return {
    el,
    isOpen: () => open,
    showIfFirstVisit() {
      if (readStorage(WELCOMED_KEY) !== '1') setOpen(true);
    },
    onToggle: (listener) => void listeners.push(listener),
  };
}
