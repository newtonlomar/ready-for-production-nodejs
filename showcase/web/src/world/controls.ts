import { createJoystick, type Joystick } from '../mobile/joystick.js';
import { stickToDrive, type DriveCommand } from '../mobile/stick-math.js';
import { onTouchUi } from '../mobile/touch.js';
import { clamp } from './util.js';

/** Normalised driving input. throttle: +1 forward / -1 reverse; steer: +1 left / -1 right. */
export interface DriveInput {
  throttle: number;
  steer: number;
  brake: boolean;
  /** Optional 0..1 share of top speed (analog stick); keyboard leaves it at 1. */
  speedCap?: number;
}

/** Window event fired when the visitor presses E / Enter (the UI may listen to it). */
export const INTERACT_EVENT = 'rfp:interact';

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Keyboard + floating analog stick (touch). The stick is heading-based, the keyboard stays throttle/steer. */
export class Controls {
  readonly input: DriveInput = { throttle: 0, steer: 0, brake: false, speedCap: 1 };
  enabled = true;

  private readonly keys = new Set<string>();
  private readonly cmd: DriveCommand = { throttle: 0, steer: 0, speedCap: 1 };
  private joystick: Joystick | undefined;
  private readonly cleanups: Array<() => void> = [];

  constructor(surface: HTMLElement) {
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
    on('blur', () => this.keys.clear());
    onTouchUi(() => {
      this.joystick = createJoystick(surface);
      this.joystick.setEnabled(this.enabled);
    });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
    }
    this.joystick?.setEnabled(enabled);
    const root = document.documentElement;
    root.dataset['input'] = enabled ? 'on' : 'off';
    window.dispatchEvent(new CustomEvent('rfp:input', { detail: { enabled } }));
  }

  /** Samples input once per frame into `this.input` (no allocation). */
  poll(carHeading = 0, camYaw = 0): DriveInput {
    const i = this.input;
    if (!this.enabled) {
      i.throttle = 0;
      i.steer = 0;
      i.brake = true;
      i.speedCap = 1;
      return i;
    }
    const k = this.keys;
    let th =
      (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let st =
      (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) -
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    let cap = 1;
    const stick = this.joystick;
    if (stick?.active) {
      const c = stickToDrive(stick.x, stick.y, carHeading, camYaw, this.cmd);
      if (c.throttle !== 0 || c.steer !== 0) {
        th = c.throttle;
        st = c.steer;
        cap = c.speedCap;
      }
    }
    i.throttle = clamp(th, -1, 1);
    i.steer = clamp(st, -1, 1);
    i.speedCap = cap;
    i.brake = k.has('Space');
    return i;
  }

  dispose(): void {
    for (const c of this.cleanups) c();
    this.joystick?.dispose();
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
