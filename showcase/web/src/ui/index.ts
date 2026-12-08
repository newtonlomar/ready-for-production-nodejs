import type { StationId, WorldApi } from '../contracts.js';
import { createApiClient } from './api.js';
import { createFooter } from './footer.js';
import { createHud } from './hud.js';
import { createI18n } from './i18n.js';
import { createPanel } from './panel.js';
import { createProgress } from './progress.js';
import { createPrompt } from './prompt.js';
import { readStorage, writeStorage } from './storage.js';
import { createTextMode } from './text-mode.js';
import { createWelcome } from './welcome.js';
import './styles.css';

const TEXT_MODE_KEY = 'textMode';
const root$ = (): HTMLElement => document.documentElement;

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/** Mounts the HTML overlay (HUD, panels, footer, i18n) on top of the 3D canvas. */
export function createUI(world: WorldApi, root: HTMLElement): void {
  const i18n = createI18n();
  const api = createApiClient();
  const progress = createProgress(world);
  const deps = { world, i18n, api, progress };

  const textMode = createTextMode(deps);
  const panel = createPanel(deps);
  const welcome = createWelcome(i18n);
  const isTextMode = (): boolean => root$().dataset.webgl === 'off';

  const hud = createHud({
    world,
    i18n,
    progress,
    isTextMode,
    setTextMode(on) {
      if (on) root$().dataset.webgl = 'off';
      else delete root$().dataset.webgl;
      writeStorage(TEXT_MODE_KEY, on ? '1' : '0');
    },
  });

  const prompt = createPrompt(i18n, progress, (id) => openStation(id));
  const footer = createFooter(i18n);

  const layer = document.createElement('div');
  layer.className = 'rfp-ui';
  layer.append(hud.el, textMode.el, prompt.el, panel.el, footer, welcome.el);
  root.append(layer);

  /** The car only drives when nothing is covering the scene. */
  const syncInput = (): void => {
    const blocked = panel.isOpen() || welcome.isOpen() || isTextMode();
    world.setInputEnabled(!blocked);
    prompt.setSuppressed(blocked);
    layer.dataset.panel = panel.isOpen() ? 'open' : 'closed';
  };

  function openStation(id: StationId): void {
    if (welcome.isOpen()) return;
    panel.open(id);
  }

  panel.onToggle(syncInput);
  welcome.onToggle(syncInput);
  world.on('nearStation', (id) => prompt.setNear(id));
  i18n.onChange(() => {
    panel.refresh();
    if (isTextMode()) textMode.render();
  });

  // Text mode: the HUD toggle sets data-webgl="off", and so may the world on a WebGL failure.
  let textRendered = false;
  const applyTextMode = (): void => {
    const on = isTextMode();
    hud.refresh();
    if (on) {
      panel.close();
      if (!textRendered) {
        textMode.render();
        textRendered = true;
      }
    } else if (textRendered) {
      textMode.teardown();
      textRendered = false;
    }
    syncInput();
  };
  new MutationObserver(applyTextMode).observe(root$(), {
    attributes: true,
    attributeFilter: ['data-webgl'],
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey)
      return;
    if (event.key === 'Escape' && panel.isOpen()) {
      panel.close();
      return;
    }
    const key = event.key.toLowerCase();
    const near = prompt.current();
    if (
      (key === 'e' || key === 'enter') &&
      near !== null &&
      !panel.isOpen() &&
      !isEditable(event.target)
    ) {
      // Enter must still activate a focused button/link; E is always ours.
      const active = document.activeElement;
      const onControl =
        active instanceof HTMLElement &&
        active !== document.body &&
        !active.closest('.prompt-wrap');
      if (key === 'enter' && onControl) return;
      event.preventDefault();
      openStation(near);
    }
  });

  if (readStorage(TEXT_MODE_KEY) === '1') root$().dataset.webgl = 'off';
  hud.restoreColor();
  applyTextMode();
  if (!isTextMode()) welcome.showIfFirstVisit();
}
