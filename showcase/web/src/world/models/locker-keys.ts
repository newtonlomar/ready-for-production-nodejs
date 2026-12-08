import { Group } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { plinth } from './common.js';
import type { ModelFactory } from './types.js';

/** A giant key on a pedestal and a locker closed with a padlock. */
export const createLockerKeys: ModelFactory = () => {
  const group = new Group();
  const b = plinth(new Builder());
  // Pedestal.
  b.cyl(PAL.lilac, 1.05, 1.15, 0.5, { p: [-1.05, 0.53, 0.3] }, 32);
  b.cyl(PAL.cream, 0.85, 0.95, 0.3, { p: [-1.05, 0.93, 0.3] }, 32);
  // The locker (coral) the padlock is attached to.
  const lx = 1.3;
  b.box(PAL.coral, 1.3, 2.4, 1.1, { p: [lx, 1.48, -0.3] }, 0.22);
  b.box(PAL.white, 1.04, 2.0, 0.06, { p: [lx, 1.4, 0.27] }, 0.04);
  b.box(PAL.cream, 1.4, 0.14, 1.2, { p: [lx, 2.72, -0.3] }, 0.06);
  for (let k = 0; k < 3; k++) {
    b.box(PAL.ink, 0.5, 0.04, 0.03, { p: [lx, 2.3 - k * 0.1, 0.32] }, 0.01);
  }
  b.sphere(PAL.ink, 0.06, { p: [lx + 0.35, 1.7, 0.33] }, 8);
  group.add(b.mesh());

  // Key (slowly turning) lying on the pedestal.
  const key = new Group();
  key.position.set(-1.05, 1.5, 0.3);
  const k = new Builder()
    .torus(PAL.butter, 0.42, 0.17, { p: [-0.78, 0, 0], r: [Math.PI / 2, 0, 0] })
    .torus(PAL.coral, 0.15, 0.06, { p: [-0.78, 0.0, 0], r: [Math.PI / 2, 0, 0] })
    .cyl(PAL.butter, 0.13, 0.13, 1.5, { p: [0.28, 0, 0], r: [0, 0, Math.PI / 2] }, 14)
    .box(PAL.butter, 0.28, 0.2, 0.46, { p: [0.85, 0, 0.26] }, 0.07)
    .box(PAL.butter, 0.22, 0.2, 0.34, { p: [0.52, 0, 0.22] }, 0.07)
    .sphere(PAL.butter, 0.15, { p: [1.03, 0, 0] }, 10);
  key.add(k.mesh());
  group.add(key);

  // Padlock (animated shake around its hook).
  const lock = new Group();
  lock.position.set(lx, 1.75, 0.36);
  const l = new Builder()
    .torus(PAL.ink, 0.22, 0.06, { p: [0, 0.3, 0] }, Math.PI)
    .box(PAL.butter, 0.55, 0.45, 0.28, { p: [0, 0, 0.05] }, 0.12)
    .sphere(PAL.ink, 0.07, { p: [0, 0.03, 0.2] }, 8)
    .box(PAL.ink, 0.04, 0.12, 0.04, { p: [0, -0.07, 0.2] }, 0.01);
  lock.add(l.mesh());
  group.add(lock);

  const N = STATION_ANIMATIONS['locker-keys'];
  let shake = 0;
  return {
    group,
    play(name, ctx): boolean {
      if (name !== N.denied) return false;
      shake = 1;
      ctx.flash(0xff4d4d);
      return true;
    },
    update(dt, time): void {
      key.rotation.y = time * 0.7;
      key.position.y = 1.5 + Math.sin(time * 1.6) * 0.06;
      if (shake > 0) {
        shake = Math.max(0, shake - dt * 1.1);
        lock.rotation.z = Math.sin(shake * 55) * 0.4 * shake;
        lock.position.x = lx + Math.sin(shake * 70) * 0.05 * shake;
      } else lock.rotation.z = 0;
    },
  };
};
