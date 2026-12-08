import { CatmullRomCurve3, Vector3 } from 'three';

/** Half width of the asphalt (cream) ribbon. */
export const ROAD_HALF_WIDTH = 4;
/** The car is kept within this lateral offset from the spline. */
export const CORRIDOR_HALF_WIDTH = 3;

/** Control points (x, z): a promenade that winds left and right, heading north first. */
const CONTROL: ReadonlyArray<readonly [number, number]> = [
  [0, 40],
  [0, 0],
  [6, -40],
  [35, -70],
  [78, -78],
  [112, -52],
  [118, -8],
  [92, 28],
  [52, 40],
  [18, 70],
  [-22, 96],
  [-68, 92],
  [-100, 58],
  [-104, 10],
  [-80, -30],
  [-92, -72],
  [-72, -112],
  [-30, -128],
  [8, -158],
];

export const curve = new CatmullRomCurve3(
  CONTROL.map(([x, z]) => new Vector3(x, 0, z)),
  false,
  'centripetal'
);
curve.arcLengthDivisions = 4000;

export const ROAD_LENGTH = curve.getLength();

/** Sample table (uniform in arc length, ~0.5 m apart) used by every helper below. */
export const SAMPLES = Math.round(ROAD_LENGTH / 0.5);
const px = new Float32Array(SAMPLES + 1);
const pz = new Float32Array(SAMPLES + 1);
const tx = new Float32Array(SAMPLES + 1);
const tz = new Float32Array(SAMPLES + 1);
{
  const v = new Vector3();
  for (let i = 0; i <= SAMPLES; i++) {
    curve.getPointAt(i / SAMPLES, v);
    px[i] = v.x;
    pz[i] = v.z;
  }
  for (let i = 0; i <= SAMPLES; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(SAMPLES, i + 1);
    const dx = (px[b] ?? 0) - (px[a] ?? 0);
    const dz = (pz[b] ?? 0) - (pz[a] ?? 0);
    const len = Math.hypot(dx, dz) || 1;
    tx[i] = dx / len;
    tz[i] = dz / len;
  }
}

function frac(t: number): { i: number; f: number } {
  const u = Math.min(1, Math.max(0, t)) * SAMPLES;
  const i = Math.min(SAMPLES - 1, Math.floor(u));
  return { i, f: u - i };
}
const F = { i: 0, f: 0 };
function locate(t: number): void {
  const r = frac(t);
  F.i = r.i;
  F.f = r.f;
}

/** Point on the road centre line at arc-length fraction t (0..1). */
export function pointAt(t: number, out = new Vector3()): Vector3 {
  locate(t);
  const i = F.i;
  return out.set(
    (px[i] ?? 0) + ((px[i + 1] ?? 0) - (px[i] ?? 0)) * F.f,
    0,
    (pz[i] ?? 0) + ((pz[i + 1] ?? 0) - (pz[i] ?? 0)) * F.f
  );
}

/** Unit tangent (direction of travel) at t. */
export function tangentAt(t: number, out = new Vector3()): Vector3 {
  locate(t);
  const i = F.i;
  out.set(
    (tx[i] ?? 0) + ((tx[i + 1] ?? 0) - (tx[i] ?? 0)) * F.f,
    0,
    (tz[i] ?? 0) + ((tz[i + 1] ?? 0) - (tz[i] ?? 0)) * F.f
  );
  return out.normalize();
}

/** Unit vector pointing to the right-hand side of the direction of travel. */
export function rightAt(t: number, out = new Vector3()): Vector3 {
  tangentAt(t, out);
  return out.set(-out.z, 0, out.x);
}

/** Arc-length fraction of the point on the road closest to (x, z). */
export function closestT(x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i <= SAMPLES; i += 4) {
    const dx = x - (px[i] ?? 0);
    const dz = z - (pz[i] ?? 0);
    const d = dx * dx + dz * dz;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  const lo = Math.max(0, best - 4);
  const hi = Math.min(SAMPLES, best + 4);
  bd = Infinity;
  for (let i = lo; i <= hi; i++) {
    const dx = x - (px[i] ?? 0);
    const dz = z - (pz[i] ?? 0);
    const d = dx * dx + dz * dz;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  let t = best;
  for (let j = Math.max(0, best - 1); j <= Math.min(SAMPLES - 1, best); j++) {
    const ax = px[j] ?? 0;
    const az = pz[j] ?? 0;
    const bx = (px[j + 1] ?? 0) - ax;
    const bz = (pz[j + 1] ?? 0) - az;
    const s = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1)));
    const dx = x - (ax + bx * s);
    const dz = z - (az + bz * s);
    const d = dx * dx + dz * dz;
    if (d <= bd) {
      bd = d;
      t = j + s;
    }
  }
  return t / SAMPLES;
}

/** Signed lateral offset (right positive) of (x, z) from the road centre at t. */
export function lateralOffset(x: number, z: number, t: number): number {
  locate(t);
  const i = F.i;
  const cx = (px[i] ?? 0) + ((px[i + 1] ?? 0) - (px[i] ?? 0)) * F.f;
  const cz = (pz[i] ?? 0) + ((pz[i + 1] ?? 0) - (pz[i] ?? 0)) * F.f;
  const ttx = tx[i] ?? 0;
  const ttz = tz[i] ?? 0;
  return (x - cx) * -ttz + (z - cz) * ttx;
}

/** Approximate distance from (x, z) to the road centre line (coarse, for scenery). */
export function roadDistance(x: number, z: number): number {
  let bd = Infinity;
  for (let i = 0; i <= SAMPLES; i += 3) {
    const dx = x - (px[i] ?? 0);
    const dz = z - (pz[i] ?? 0);
    const d = dx * dx + dz * dz;
    if (d < bd) bd = d;
  }
  return Math.sqrt(bd);
}

/** Bounding box of the centre line, for framing and scenery. */
export const ROAD_BOUNDS = (() => {
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (let i = 0; i <= SAMPLES; i++) {
    minX = Math.min(minX, px[i] ?? 0);
    maxX = Math.max(maxX, px[i] ?? 0);
    minZ = Math.min(minZ, pz[i] ?? 0);
    maxZ = Math.max(maxZ, pz[i] ?? 0);
  }
  return { minX, maxX, minZ, maxZ };
})();

/** Raw sample accessors for mesh sweeps. */
export function sampleAt(i: number): { x: number; z: number; tx: number; tz: number } {
  const k = Math.min(SAMPLES, Math.max(0, i));
  return { x: px[k] ?? 0, z: pz[k] ?? 0, tx: tx[k] ?? 0, tz: tz[k] ?? 1 };
}
