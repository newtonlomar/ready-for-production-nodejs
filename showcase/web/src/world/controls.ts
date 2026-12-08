import { clamp } from './util.js';

/** Normalised driving input. throttle: +1 forward / -1 reverse; steer: +1 left / -1 right. */
export interface DriveInput {
  throttle: number;
  steer: number;
  brake: boolean;
}

/** Window event fired when the visitor presses E / Enter (the UI may listen to it). */
export const INTERACT_EVENT = 'rfp:interact';

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Keyboard + touch joystick. Owns a single DOM element (the joystick) outside the canvas. */
export class Controls {
  readonly input: DriveInput = { throttle: 0, steer: 0, brake: false };
  enabled = true;

  private readonly keys = new Set<string>();
  private readonly stick = { x: 0, y: 0 };
  private joystick: HTMLDivElement | undefined;
  private knob: HTMLDivElement | undefined;
  private pointerId = -1;
  private readonly radius = 56;
  private readonly cleanups: Array<() => void> = [];

  constructor(touch: boolean) {
    const on = <K extends keyof WindowEventMap>(
      type: K,
      fn: (e: WindowEventMap[K]) => void
    ): void => {
      window.addEventListener(type, fn);
      this.cleanups.push(() => window.removeEventListener(type, fn));
    };
    on('keydown', (e) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
      if (e.code === 'KeyE' || e.code === 'Enter') {
        if (!e.repeat && this.enabled) window.dispatchEvent(new CustomEvent(INTERACT_EVENT));
        return;
      }
      if (!this.enabled || !HANDLED.has(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => {
      this.keys.clear();
      this.release();
    });
    if (touch) this.createJoystick();
  }

  private createJoystick(): void {
    const base = document.createElement('div');
    const knob = document.createElement('div');
    const s = base.style;
    s.position = 'fixed';
    s.left = 'calc(20px + env(safe-area-inset-left, 0px))';
    s.bottom = 'calc(76px + env(safe-area-inset-bottom, 0px))';
    s.width = s.height = `${this.radius * 2 + 16}px`;
    s.borderRadius = '50%';
    s.background = 'rgba(255, 250, 242, 0.16)';
    s.border = '3px solid rgba(255, 250, 242, 0.55)';
    s.touchAction = 'none';
    s.zIndex = '5';
    s.userSelect = 'none';
    (s as CSSStyleDeclaration & { webkitUserSelect: string }).webkitUserSelect = 'none';
    const k = knob.style;
    k.position = 'absolute';
    k.left = k.top = '50%';
    k.width = k.height = '52px';
    k.margin = '-26px 0 0 -26px';
    k.borderRadius = '50%';
    k.background = 'rgba(255, 250, 242, 0.85)';
    k.boxShadow = '0 3px 10px rgba(74, 69, 96, 0.25)';
    k.pointerEvents = 'none';
    base.appendChild(knob);
    base.setAttribute('aria-hidden', 'true');
    document.body.appendChild(base);
    this.joystick = base;
    this.knob = knob;

    const move = (e: PointerEvent): void => {
      const rect = base.getBoundingClientRect();
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > this.radius) {
        dx = (dx / len) * this.radius;
        dy = (dy / len) * this.radius;
      }
      this.stick.x = dx / this.radius;
      this.stick.y = dy / this.radius;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    base.addEventListener('pointerdown', (e) => {
      if (this.pointerId !== -1) return;
      this.pointerId = e.pointerId;
      base.setPointerCapture(e.pointerId);
      move(e);
      e.preventDefault();
    });
    base.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointerId) move(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.pointerId) this.release();
    };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
  }

  private release(): void {
    this.pointerId = -1;
    this.stick.x = this.stick.y = 0;
    if (this.knob) this.knob.style.transform = 'translate(0, 0)';
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.release();
    }
    if (this.joystick) this.joystick.style.display = enabled ? '' : 'none';
  }

  /** Samples input once per frame into `this.input` (no allocation). */
  poll(): DriveInput {
    const i = this.input;
    if (!this.enabled) {
      i.throttle = 0;
      i.steer = 0;
      i.brake = true;
      return i;
    }
    const k = this.keys;
    let th =
      (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let st =
      (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) -
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    const dead = 0.12;
    const sx = Math.abs(this.stick.x) > dead ? this.stick.x : 0;
    const sy = Math.abs(this.stick.y) > dead ? this.stick.y : 0;
    if (sy !== 0) th = clamp(-sy * 1.25, -1, 1);
    if (sx !== 0) st = clamp(-sx * 1.25, -1, 1);
    i.throttle = th;
    i.steer = st;
    i.brake = k.has('Space');
    return i;
  }

  dispose(): void {
    for (const c of this.cleanups) c();
    this.joystick?.remove();
  }
}

const HANDLED = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);
