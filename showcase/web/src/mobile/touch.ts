/** Touch-UI detection shared by the joystick and the action button. */

type Listener = () => void;
const listeners = new Set<Listener>();
let active = false;
let initialised = false;

const forcedByUrl = (): boolean => {
  const p = new URLSearchParams(location.search);
  return p.has('touch') || p.has('joystick');
};

function activate(): void {
  if (active) return;
  active = true;
  document.documentElement.dataset['touch'] = 'on';
  for (const l of [...listeners]) l();
  listeners.clear();
}

function init(): void {
  if (initialised) return;
  initialised = true;
  if (forcedByUrl() || window.matchMedia('(pointer: coarse)').matches) {
    activate();
    return;
  }
  // Hybrid laptops: switch the touch UI on at the first real touch.
  const onPointer = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return;
    window.removeEventListener('pointerdown', onPointer, true);
    activate();
  };
  window.addEventListener('pointerdown', onPointer, true);
}

/** Calls `cb` once the touch UI is wanted (immediately on phones / `?touch`, else at the first touch). */
export function onTouchUi(cb: Listener): void {
  init();
  if (active) cb();
  else listeners.add(cb);
}

/** True when the device (or a debug flag) asked for the touch UI. */
export const touchUiActive = (): boolean => active;
export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
