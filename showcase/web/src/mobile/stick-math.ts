/**
 * Pure maths of the virtual analog stick (no DOM, no Three.js, unit-tested).
 *
 * The stick expresses a desired *heading relative to the camera*: pushing it towards the top of the screen means
 * "drive towards where the camera looks". The car steers towards that heading and accelerates in proportion to how far
 * the stick is pushed, so it feels like a top-down arcade game instead of tank controls.
 */

/** Fraction of the stick radius that is ignored (thumb jitter). */
export const DEAD_ZONE = 0.12;

/** Heading error (radians) at which steering saturates. Smaller = snappier. */
const STEER_FULL_AT = 0.45;
/** Up to this heading error the car drives at full commanded throttle. */
const FORWARD_FULL = (55 * Math.PI) / 180;
/** Beyond this heading error the stick means "back up". */
const REVERSE_FROM = (135 * Math.PI) / 180;
/** Throttle floor while turning on the spot, so the car keeps rolling and can actually steer. */
const CREEP = 0.38;

export interface DriveCommand {
  /** +1 forward / -1 reverse. */
  throttle: number;
  /** +1 left / -1 right (the car's convention). */
  steer: number;
  /** 0..1 share of top speed the stick allows (analog magnitude). */
  speedCap: number;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Shortest signed angle from `a` to `b`, in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

/**
 * Radial dead zone: returns the stick magnitude in 0..1 after removing the dead zone and re-scaling, so the output
 * starts at 0 right at the edge of the dead zone (no jump).
 */
export function stickMagnitude(x: number, y: number, deadZone = DEAD_ZONE): number {
  const raw = Math.min(1, Math.hypot(x, y));
  if (raw <= deadZone) return 0;
  return (raw - deadZone) / (1 - deadZone);
}

/**
 * Maps a stick deflection to a driving command.
 *
 * @param x stick right (+) / left (-), -1..1
 * @param y stick up (+) / down (-), -1..1 (up = away from the player on screen)
 * @param carHeading car yaw (radians, 0 = +Z, increases towards +X)
 * @param camYaw camera yaw in the same convention: world direction that is "up" on screen
 */
export function stickToDrive(
  x: number,
  y: number,
  carHeading: number,
  camYaw: number,
  out: DriveCommand = { throttle: 0, steer: 0, speedCap: 1 }
): DriveCommand {
  const mag = stickMagnitude(x, y);
  if (mag === 0) {
    out.throttle = 0;
    out.steer = 0;
    out.speedCap = 1;
    return out;
  }
  // Screen-right is world -X when the camera looks along +Z, hence the minus sign.
  const wanted = camYaw - Math.atan2(x, y);
  const err = angleDelta(carHeading, wanted);
  const abs = Math.abs(err);
  // Gentle ease so small pushes are precise and full pushes reach full power.
  const power = mag * (0.35 + 0.65 * mag);
  out.speedCap = 0.3 + 0.7 * mag;

  if (abs >= REVERSE_FROM) {
    // Pulling the opposite way: brake, then back up in a straight line.
    out.throttle = -power;
    out.steer = 0;
    return out;
  }
  out.steer = clamp(err / STEER_FULL_AT, -1, 1);
  // Fade the throttle as the heading error grows, but keep a creep so the car can swing round.
  const k =
    abs <= FORWARD_FULL ? 1 : 1 - smooth((abs - FORWARD_FULL) / (REVERSE_FROM - FORWARD_FULL));
  out.throttle = power * (CREEP + (1 - CREEP) * k);
  return out;
}
