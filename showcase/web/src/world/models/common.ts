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
