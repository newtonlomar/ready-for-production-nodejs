import type { StationId } from '../contracts.js';
import { h, icon } from './dom.js';
import { createStationView, type StationDeps, type StationView } from './station-view.js';

export interface Panel {
  el: HTMLElement;
  open(id: StationId): void;
  close(): void;
  isOpen(): boolean;
  /** Re-render the current stop (after a language change). */
  refresh(): void;
  onToggle(listener: (open: boolean) => void): void;
}

/** Slide-in card (right side on desktop, bottom sheet on mobile) hosting one station view. */
export function createPanel(deps: StationDeps): Panel {
  const { t } = deps.i18n;
  const body = h('div', { class: 'panel-body' });
  const closeButton = h(
    'button',
    { class: 'icon-btn panel-close', type: 'button' },
    icon('close', 20)
  );
  const el = h(
    'aside',
    { class: 'panel', role: 'dialog', 'aria-modal': 'false', 'data-open': 'false' },
    closeButton,
    body
  );
  el.inert = true;

  let current: StationId | null = null;
  let view: StationView | null = null;
  let returnFocus: HTMLElement | null = null;
  const listeners: ((open: boolean) => void)[] = [];

  const renderView = (focusHeading: boolean): void => {
    if (!current) return;
    view?.dispose();
    view = createStationView(deps, current, 2);
    body.replaceChildren(view.el);
    body.scrollTop = 0;
    el.setAttribute('aria-labelledby', 'panel-title');
    view.heading.id = 'panel-title';
    closeButton.setAttribute('aria-label', t('panel.close'));
    if (focusHeading) view.heading.focus({ preventScroll: true });
  };

  const panel: Panel = {
    el,
    open(id) {
      if (current === null) {
        returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      current = id;
      el.inert = false;
      el.dataset.open = 'true';
      renderView(true);
      for (const listener of listeners) listener(true);
    },
    close() {
      if (current === null) return;
      current = null;
      view?.dispose();
      view = null;
      el.dataset.open = 'false';
      el.inert = true;
      const target = returnFocus;
      returnFocus = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
      for (const listener of listeners) listener(false);
    },
    isOpen: () => current !== null,
    refresh: () => renderView(false),
    onToggle: (listener) => void listeners.push(listener),
  };

  closeButton.addEventListener('click', () => panel.close());
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      panel.close();
    }
  });
  return panel;
}
