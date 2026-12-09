import type { StationId, WorldApi } from '../contracts.js';
import { createApiClient } from './api.js';
import { createFooter } from './footer.js';
import { createGuide } from './guide.js';
import { createHud, type Hud } from './hud.js';
import { createI18n } from './i18n.js';
import { createPanel } from './panel.js';
import { STATIONS, STUBBED, createProgress, zoneOf } from './progress.js';
import { createPrompt } from './prompt.js';
import { readStorage, writeStorage } from './storage.js';
import { createTextMode } from './text-mode.js';
import type { Services, VisitorLocker } from './stations/types.js';
import { createWelcome } from './welcome.js';
import './styles.css';

const TEXT_MODE_KEY = 'textMode';
const root$ = (): HTMLElement => document.documentElement;

const SYNC_DELAY_MS = 600;
/** Dispatched on `window` by the world (E/Enter) and by the touch ACTION button. */
const INTERACT_EVENT = 'rfp:interact';

/** Mounts the HTML overlay (HUD, panels, footer, i18n) on top of the 3D canvas. */
export function createUI(world: WorldApi, root: HTMLElement): void {
  const i18n = createI18n();
  const api = createApiClient();
  const progress = createProgress(world);
  const lockerState: { current: VisitorLocker | null; existedAtLoad: boolean } = {
    current: null,
    existedAtLoad: false,
  };
  let hudRef: Hud | null = null;
  const services: Services = {
    carColor: () => hudRef?.color() ?? '#ff8a7a',
    setCarColor: (hex) => hudRef?.setColor(hex),
    onColor: (listener) => hudRef?.onColor(listener) ?? (() => undefined),
    locker: () => lockerState.current,
    setLocker: (locker) => {
      lockerState.current = locker;
    },
    lockerExistedAtLoad: () => lockerState.existedAtLoad,
  };
  const deps = {
    world,
    i18n,
    api,
    progress,
    services,
    goTo: (id: StationId): void => goToStation(id),
  };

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

  hudRef = hud;
  const prompt = createPrompt(i18n, progress, (id) => openStation(id));
  const footer = createFooter(i18n);
  const guide = createGuide({
    i18n,
    goTo: (id) => goToStation(id),
    hintZone: (zone) => hud.hintZone(zone),
  });

  const layer = document.createElement('div');
  layer.className = 'rfp-ui';
  layer.append(hud.el, textMode.el, prompt.el, prompt.chip, guide.el, panel.el, footer, welcome.el);
  root.append(layer);

  /** The car only drives when nothing is covering the scene. */
  const syncInput = (): void => {
    const blocked = panel.isOpen() || welcome.isOpen() || hud.isMenuOpen() || isTextMode();
    world.setInputEnabled(!blocked);
    prompt.setSuppressed(blocked);
    layer.dataset.panel = panel.isOpen() ? 'open' : 'closed';
  };

  function goToStation(id: StationId): void {
    if (isTextMode()) {
      const target = document.getElementById(`stop-${id}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      target?.querySelector<HTMLElement>('.station-title')?.focus({ preventScroll: true });
    } else {
      panel.open(id);
    }
  }

  function openStation(id: StationId): void {
    if (welcome.isOpen()) return;
    panel.open(id);
  }

  panel.onToggle(syncInput);
  panel.onToggle(() => guide.hide());
  progress.onChange(() => guide.hide());
  hud.onMenu(syncInput);
  welcome.onToggle(syncInput);
  // The world has no "hit the barrier" event, so the guide infers it: the car is parked at the last
  // stop of a zone whose stops are not all done, and it has stopped moving for a moment.
  let lastNear: StationId | null = null;
  let stillTimer: ReturnType<typeof setTimeout> | undefined;
  const REST_MS = 1400;
  const maybeGuide = (): void => {
    if (lastNear === null || panel.isOpen() || welcome.isOpen() || isTextMode()) return;
    const zone = zoneOf(lastNear);
    const pending = progress.pendingIn(zone);
    const lastStop = STATIONS.filter((st) => st.zone === zone && !STUBBED.has(st.id)).at(-1)?.id;
    if (lastNear !== lastStop || pending.every((id) => id === lastNear)) return;
    guide.show(zone, pending);
  };
  world.on('speed', (mps) => {
    if (mps > 1) {
      clearTimeout(stillTimer);
      stillTimer = undefined;
      if (guide.isShown()) guide.hide();
    } else if (mps < 0.2 && stillTimer === undefined) {
      stillTimer = setTimeout(() => {
        stillTimer = undefined;
        maybeGuide();
      }, REST_MS);
    }
  });
  world.on('nearStation', (id) => {
    prompt.setNear(id);
    if (id !== null) lastNear = id;
  });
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
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (panel.isOpen()) panel.close();
    else if (hud.isMenuOpen()) hud.closeMenu();
  });

  // Tapping anywhere outside the HUD closes its menu (and gives the car back).
  document.addEventListener('pointerdown', (event) => {
    if (hud.isMenuOpen() && !hud.el.contains(event.target as Node)) hud.closeMenu();
  });

  // The world fires `rfp:interact` on E/Enter, and the touch ACTION button dispatches the same event.
  // It is the only interact path, so one press can never open the panel twice.
  window.addEventListener(INTERACT_EVENT, () => {
    const near = prompt.current();
    if (near !== null && !panel.isOpen() && !welcome.isOpen()) openStation(near);
  });

  // The server is the source of truth: a saved locker decides the car color on load.
  async function loadLocker(): Promise<void> {
    const result = await api.getLocker();
    if (!result.ok) return;
    const { nickname, carColor } = result.data;
    lockerState.current = { nickname, carColor };
    lockerState.existedAtLoad = true;
    hud.setColor(carColor);
    showToast(i18n.t('hud.welcomeBack', { name: nickname }));
  }

  // After a locker exists, picking a new color is saved to it too (debounced).
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  hud.onColor((hex) => {
    const locker = lockerState.current;
    if (!locker || locker.carColor === hex) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      void api.putLocker({ nickname: locker.nickname, carColor: hex }).then((result) => {
        if (result.ok) lockerState.current = { nickname: result.data.nickname, carColor: hex };
      });
    }, SYNC_DELAY_MS);
  });

  function showToast(message: string): void {
    const toast = document.createElement('p');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    layer.append(toast);
    setTimeout(() => toast.remove(), 5200);
  }

  if (readStorage(TEXT_MODE_KEY) === '1') root$().dataset.webgl = 'off';
  hud.restoreColor();
  void loadLocker();
  applyTextMode();
  syncInput();
  if (!isTextMode()) welcome.showIfFirstVisit();
}
