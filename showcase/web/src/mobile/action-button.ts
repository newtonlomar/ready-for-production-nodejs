import './mobile.css';
import type { StationId, WorldApi } from '../contracts.js';
import { onTouchUi, reducedMotion } from './touch.js';

/** Same event name the keyboard (E / Enter) fires; the UI opens the nearby station on it. */
const INTERACT_EVENT = 'rfp:interact';

const TEXT: Record<'en' | 'pt-BR', { label: string; aria: string }> = {
  en: { label: 'Enter', aria: 'Open this stop' },
  'pt-BR': { label: 'Entrar', aria: 'Abrir esta parada' },
};
const pick = (): { label: string; aria: string } =>
  document.documentElement.lang.toLowerCase().startsWith('pt') ? TEXT['pt-BR'] : TEXT.en;

const ICON =
  '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false">' +
  '<path d="M5 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3.2" ' +
  'stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * Big round action button, bottom-right. Visible only near a station on touch devices (and when no panel is open,
 * which the world signals with `html[data-input="off"]`). Also gives a short haptic tick on arrival.
 */
export function mountActionButton(world: WorldApi): () => void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rfp-m rfp-action';
  button.hidden = true;
  const icon = document.createElement('span');
  icon.className = 'rfp-action__icon';
  icon.innerHTML = ICON;
  const text = document.createElement('span');
  text.className = 'rfp-action__text';
  button.append(icon, text);

  const localise = (): void => {
    const t = pick();
    text.textContent = t.label;
    button.setAttribute('aria-label', t.aria);
  };
  localise();
  const langWatch = new MutationObserver(localise);
  langWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  let near: StationId | null = null;
  let touch = false;
  const sync = (): void => {
    const show = touch && near !== null;
    if (show && button.hidden) {
      button.hidden = false;
      // restart the pop-in animation
      button.classList.remove('is-pop');
      void button.offsetWidth;
      button.classList.add('is-pop');
    } else if (!show) {
      button.hidden = true;
    }
  };

  const offNear = world.on('nearStation', (id) => {
    const arrived = id !== null && near === null;
    near = id;
    sync();
    if (arrived && touch && !reducedMotion()) navigator.vibrate?.(8);
  });
  button.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent(INTERACT_EVENT));
  });
  // Keep the thumb on the button from starting a stick/scroll gesture underneath.
  button.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.appendChild(button);
  onTouchUi(() => {
    touch = true;
    sync();
  });

  return () => {
    offNear();
    langWatch.disconnect();
    button.remove();
  };
}
