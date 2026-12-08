import { BufferGeometry, Float32BufferAttribute, Vector3, type Color, type Curve } from 'three';
import type { Builder } from '../build.js';
import { PAL } from '../materials.js';

/** Round cream plaza every booth stands on. */
export function plinth(b: Builder): Builder {
  return b.cyl(PAL.cream, 2.9, 3.0, 0.28, { p: [0, 0.14, 0] }, 40);
}

/** Damped spring (semi-implicit Euler), for door swings, shakes and bounces. */
export class Spring {
  v = 0;
  constructor(
    public x = 0,
    public target = 0,
    private readonly k = 60,
    private readonly c = 8
  ) {}
  step(dt: number): void {
    this.v += ((this.target - this.x) * this.k - this.v * this.c) * dt;
    this.x += this.v * dt;
  }
  get settled(): boolean {
    return Math.abs(this.v) < 0.01 && Math.abs(this.target - this.x) < 0.005;
  }
}

/** `prefix:value` animation names: returns the value part, or null. */
export function parseParam(name: string, prefix: string): string | null {
  return name.startsWith(`${prefix}:`) ? name.slice(prefix.length + 1) : null;
}

export const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Sweeps a (lateral, height) profile along a curve; use DoubleSide materials with it. */
export function sweepCurve(
  curve: Curve<Vector3>,
  samples: number,
  profile: ReadonlyArray<readonly [number, number]>,
  closedProfile: boolean,
  color?: Color
): BufferGeometry {
  const T = new Vector3();
  const R = new Vector3();
  const U = new Vector3();
  const P = new Vector3();
  const Y = new Vector3(0, 1, 0);
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    curve.getPointAt(u, P);
    curve.getTangentAt(u, T);
    R.crossVectors(T, Y).normalize();
    U.crossVectors(R, T).normalize();
    for (const [lat, h] of profile) {
      pos.push(P.x + R.x * lat + U.x * h, P.y + R.y * lat + U.y * h, P.z + R.z * lat + U.z * h);
      if (color) col.push(color.r, color.g, color.b);
    }
  }
  const cols = profile.length;
  const segs = closedProfile ? cols : cols - 1;
  const idx: number[] = [];
  for (let r = 0; r < samples; r++) {
    for (let k = 0; k < segs; k++) {
      const a = r * cols + k;
      const b = r * cols + ((k + 1) % cols);
      const c = (r + 1) * cols + k;
      const d = (r + 1) * cols + ((k + 1) % cols);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  if (color) g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
