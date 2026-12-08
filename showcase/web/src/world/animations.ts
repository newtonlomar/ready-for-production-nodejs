/**
 * Named station animations the UI can trigger with `world.playStationAnimation(id, name)`.
 * Unknown names fall back to the default squash bounce plus confetti.
 * Import this file as a type (`import type { ... }`) from the UI.
 */
export const STATION_ANIMATIONS = {
  lockers: { saved: 'locker-saved', opened: 'locker-opened' },
  'locker-keys': { denied: 'key-denied' },
  popcorn: { popping: 'popcorn-popping', ready: 'popcorn-ready', stale: 'popcorn-stale' },
  turnstile: { pass: 'turnstile-pass', blocked: 'turnstile-blocked' },
  'roller-coaster': {
    queue: 'coaster-queue',
    depart: 'coaster-depart',
    retry: 'coaster-retry',
    done: 'coaster-done',
  },
  'ferris-wheel': { event: 'gondola-event' },
  'log-flume': { flow: 'flume-flow', backpressure: 'flume-backpressure', resume: 'flume-resume' },
  'safety-inspection': { pass: 'inspect-pass', fail: 'inspect-fail' },
  'container-dock': { load: 'container-load' },
  'control-tower': { restart: 'pod-restart' },
  'hall-of-fame': { paint: 'wall-paint' },
  wristband: { issued: 'wristband-issued', vipOpen: 'vip-open', vipDenied: 'vip-denied' },
} as const;

export type AnimatedStationId = keyof typeof STATION_ANIMATIONS;

/** Union of the animation names of one station, or of all stations when omitted. */
export type StationAnimationName<K extends AnimatedStationId = AnimatedStationId> =
  (typeof STATION_ANIMATIONS)[K][keyof (typeof STATION_ANIMATIONS)[K]];

/** Parametrised animation names (`gondolas:3`, `striker:72`, `pods:5/8`, ...). */
export type ParamAnimationName =
  | `gondolas:${number}`
  | `striker:${number}`
  | `container-highlight:${number}`
  | `pods:${number}/${number}`
  | `pipeline:${number}`
  | 'pipeline:fail';
