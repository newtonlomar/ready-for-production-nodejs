import { Group } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { Spring, plinth } from './common.js';
import type { ModelFactory } from './types.js';

const COLORS = [PAL.sky, PAL.coral, PAL.butter, PAL.mint];
const OPEN = -1.45;
const AJAR = -1.0;

/** A row of chunky numbered lockers; locker 2 has a working door. */
export const createLockers: ModelFactory = () => {
  const group = new Group();
  const b = plinth(new Builder());
  const w = 0.98;
  const front = 0.52;
  b.box(PAL.cream, 3.7, 0.4, 0.8, { p: [0, 0.5, 1.7] }, 0.14); // bench
  b.cyl(PAL.cream, 0.1, 0.1, 0.3, { p: [-1.5, 0.35, 1.7] }, 8);
  b.cyl(PAL.cream, 0.1, 0.1, 0.3, { p: [1.5, 0.35, 1.7] }, 8);
  COLORS.forEach((c, i) => {
    const x = (i - 1.5) * w;
    b.box(c, w - 0.04, 2.3, 1.0, { p: [x, 1.43, -0.2] }, 0.18);
    b.box(PAL.cream, w - 0.1, 0.12, 1.1, { p: [x, 2.62, -0.2] }, 0.05);
    if (i !== 1) {
      b.box(PAL.white, w - 0.24, 2.0, 0.06, { p: [x, 1.4, front + 0.02] }, 0.04);
      b.sphere(PAL.ink, 0.06, { p: [x + 0.25, 1.35, front + 0.08] }, 8);
      for (let k = 0; k < 3; k++) {
        b.box(PAL.ink, 0.36, 0.04, 0.03, { p: [x, 2.18 - k * 0.1, front + 0.06] }, 0.01);
      }
      for (let k = 0; k <= i; k++) {
        b.sphere(PAL.coralDark, 0.045, { p: [x - 0.12 + k * 0.1, 1.85, front + 0.08] }, 6);
      }
    }
  });
  // Interior of locker 2 (revealed when its door is open) with a saved toy car inside.
  const x1 = -0.5 * w;
  b.box(0x5b4f73, w - 0.2, 2.0, 0.08, { p: [x1, 1.4, front - 0.06] }, 0.03);
  b.box(PAL.coral, 0.4, 0.22, 0.3, { p: [x1, 0.6, front - 0.2] }, 0.08);
  b.sphere(PAL.butter, 0.1, { p: [x1 + 0.1, 0.5, front - 0.05] }, 8);
  const body = b.mesh();
  body.castShadow = true;
  group.add(body);

  // Animated door: hinge on its left edge.
  const door = new Group();
  door.position.set(x1 - (w - 0.2) / 2, 0, front + 0.04);
  const d = new Builder()
    .box(COLORS[1] as number, w - 0.2, 2.0, 0.1, { p: [(w - 0.2) / 2, 1.4, 0] }, 0.05)
    .box(PAL.white, w - 0.36, 1.84, 0.04, { p: [(w - 0.2) / 2, 1.4, 0.06] }, 0.03)
    .sphere(PAL.butter, 0.08, { p: [w - 0.2 - 0.14, 1.35, 0.12] }, 8)
    .sphere(PAL.coralDark, 0.045, { p: [0.3, 1.85, 0.1] }, 6)
    .sphere(PAL.coralDark, 0.045, { p: [0.4, 1.85, 0.1] }, 6)
    .box(PAL.ink, 0.36, 0.04, 0.03, { p: [0.4, 2.18, 0.1] }, 0.01);
  door.add(d.mesh());
  group.add(door);

  const spring = new Spring(AJAR, AJAR, 55, 6);
  door.rotation.y = spring.x;
  const N = STATION_ANIMATIONS.lockers;

  return {
    group,
    play(name, ctx): boolean {
      if (name === N.saved) {
        spring.x = OPEN;
        spring.v = 0;
        spring.target = 0;
        ctx.bounce();
        ctx.confetti();
        return true;
      }
      if (name === N.opened) {
        spring.target = OPEN;
        return true;
      }
      return false;
    },
    update(dt): void {
      if (spring.settled) return;
      spring.step(Math.min(dt, 0.03));
      if (spring.x > 0) {
        spring.x = 0;
        spring.v = -spring.v * 0.4;
      }
      door.rotation.y = spring.x;
    },
  };
};
