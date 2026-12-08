import './mobile.css';

/** Share of the screen width (from the left) where a thumb can summon the stick. */
const ZONE = 0.45;
/** Knob travel radius in CSS px. */
const RADIUS = 56;
const EDGE = 12;

export interface Joystick {
  /** Deflection, -1..1: x right (+), y up (+). Zero when released. */
  readonly x: number;
  readonly y: number;
  readonly active: boolean;
  /** Releases the stick and hides it while disabled. */
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

/**
 * Floating analog stick. It appears under the thumb anywhere in the left part of `surface` (the game canvas), tracks
 * a single pointer, and springs back to a resting ghost at the bottom-left on release.
 */
export function createJoystick(surface: HTMLElement): Joystick {
  const root = document.createElement('div');
  root.className = 'rfp-m rfp-stick';
  root.setAttribute('aria-hidden', 'true');
  const base = document.createElement('div');
  base.className = 'rfp-stick__base';
  const knob = document.createElement('div');
  knob.className = 'rfp-stick__knob';
  base.appendChild(knob);
  const rest = document.createElement('div');
  rest.className = 'rfp-stick__rest';
  root.append(rest, base);
  document.body.appendChild(root);

  const state = { x: 0, y: 0, active: false };
  let pointerId = -1;
  let cx = 0;
  let cy = 0;
  let enabled = true;

  const place = (x: number, y: number): void => {
    cx = x;
    cy = y;
    base.style.transform = `translate3d(${x - base.offsetWidth / 2}px, ${y - base.offsetHeight / 2}px, 0)`;
  };
  const goRest = (): void => {
    const r = rest.getBoundingClientRect();
    place(r.left + r.width / 2, r.top + r.height / 2);
  };
  goRest();

  const setKnob = (dx: number, dy: number): void => {
    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  };

  const release = (): void => {
    if (pointerId !== -1 && surface.hasPointerCapture(pointerId)) {
      try {
        surface.releasePointerCapture(pointerId);
      } catch {
        // pointer already gone
      }
    }
    pointerId = -1;
    state.x = state.y = 0;
    state.active = false;
    root.classList.remove('is-active');
    setKnob(0, 0);
    goRest();
  };

  const track = (e: PointerEvent): void => {
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    state.x = dx / RADIUS;
    state.y = -dy / RADIUS;
    setKnob(dx, dy);
  };

  const onDown = (e: PointerEvent): void => {
    if (!enabled || pointerId !== -1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.clientX > window.innerWidth * ZONE) return;
    pointerId = e.pointerId;
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {
      // not capturable (synthetic event): tracking still works while the pointer stays over the surface
    }
    const half = base.offsetWidth / 2 + EDGE;
    place(
      Math.min(Math.max(e.clientX, half), window.innerWidth - half),
      Math.min(Math.max(e.clientY, half), window.innerHeight - half)
    );
    state.active = true;
    root.classList.add('is-active');
    track(e);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return;
    track(e);
    e.preventDefault();
  };
  const onEnd = (e: PointerEvent): void => {
    if (e.pointerId === pointerId) release();
  };
  const stop = (e: Event): void => e.preventDefault();
  const onVisibility = (): void => {
    if (document.hidden) release();
  };

  surface.addEventListener('pointerdown', onDown);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onEnd);
  surface.addEventListener('pointercancel', onEnd);
  surface.addEventListener('lostpointercapture', onEnd);
  // No long-press menu, no page scroll / rubber-band while the finger is on the game layer.
  surface.addEventListener('contextmenu', stop);
  surface.addEventListener('touchmove', stop, { passive: false });
  window.addEventListener('resize', goRest);
  window.addEventListener('orientationchange', goRest);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    get x() {
      return state.x;
    },
    get y() {
      return state.y;
    },
    get active() {
      return state.active;
    },
    setEnabled(on: boolean): void {
      enabled = on;
      if (!on) release();
    },
    dispose(): void {
      release();
      surface.removeEventListener('pointerdown', onDown);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerup', onEnd);
      surface.removeEventListener('pointercancel', onEnd);
      surface.removeEventListener('lostpointercapture', onEnd);
      surface.removeEventListener('contextmenu', stop);
      surface.removeEventListener('touchmove', stop);
      window.removeEventListener('resize', goRest);
      window.removeEventListener('orientationchange', goRest);
      document.removeEventListener('visibilitychange', onVisibility);
      root.remove();
    },
  };
}
