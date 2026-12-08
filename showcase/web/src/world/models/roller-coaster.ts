import { CatmullRomCurve3, Group, TubeGeometry, Vector3 } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { ease } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['roller-coaster'];
const CARS = 4;
const GAP = 0.034;
const REST = 0.115; // head of the train while it waits on the platform
const HILL = 0.34; // first crest, where a failed run stalls
const CAR_COLORS = [PAL.coral, PAL.butter, PAL.sky, PAL.mint];

type Phase = 'idle' | 'depart' | 'retry';

/** Compact looping coaster: platform with queue rails, track on supports and a 4-car train. */
export const createRollerCoaster: ModelFactory = () => {
  const group = new Group();
  const curve = new CatmullRomCurve3(
    (
      [
        [-2.6, 1.3, 1.8],
        [2.4, 1.3, 1.8],
        [5.2, 2.4, 0],
        [5.6, 5.4, -3.4],
        [3.4, 2.4, -6.2],
        [-0.5, 1.2, -7],
        [-4, 3.8, -6],
        [-6, 2.4, -3],
        [-5, 1.5, 0],
      ] as const
    ).map(([x, y, z]) => new Vector3(x, y, z)),
    true,
    'centripetal'
  );
  curve.arcLengthDivisions = 600;

  const b = new Builder();
  b.cyl(PAL.cream, 8.4, 8.6, 0.28, { p: [0, 0.14, -2.2] }, 48);
  // Platform, canopy, queue maze.
  b.box(PAL.lilac, 6.2, 0.7, 2.0, { p: [0, 0.63, 1.9] }, 0.2);
  b.box(PAL.cream, 6.4, 0.12, 2.2, { p: [0, 1.0, 1.9] }, 0.05);
  for (const x of [-3, 3]) b.cyl(PAL.cream, 0.1, 0.1, 2.4, { p: [x, 2.2, 2.7] }, 8);
  for (let i = 0; i < 9; i++) {
    b.box(
      i % 2 ? PAL.white : PAL.coral,
      0.7,
      0.1,
      1.7,
      { p: [(i - 4) * 0.7, 3.4, 2.1], r: [-0.18, 0, 0] },
      0.04
    );
  }
  const rails = [
    [-1.2, 4.7],
    [1.2, 5.7],
    [-1.2, 6.7],
  ] as const;
  for (const [x, z] of rails) {
    b.box(PAL.butter, 4.4, 0.1, 0.1, { p: [x, 0.95, z] }, 0.04);
    b.box(PAL.butter, 4.4, 0.1, 0.1, { p: [x, 0.6, z] }, 0.04);
    for (const dx of [-2.2, 0, 2.2]) b.cyl(PAL.coral, 0.07, 0.07, 1.0, { p: [x + dx, 0.8, z] }, 8);
  }
  // Track on supports.
  b.add(new TubeGeometry(curve, 260, 0.15, 8, true), PAL.coral);
  const p = new Vector3();
  for (let i = 0; i < 26; i++) {
    curve.getPointAt(i / 26, p);
    if (p.y > 1.7)
      b.cyl(PAL.cream, 0.1, 0.12, p.y - 0.3, { p: [p.x, (p.y - 0.3) / 2 + 0.2, p.z] }, 8);
  }
  group.add(b.mesh());

  const cars = CAR_COLORS.slice(0, CARS).map((c) => {
    const g = new Group();
    g.add(
      new Builder()
        .box(c, 0.95, 0.42, 1.2, { p: [0, 0.4, 0] }, 0.18)
        .box(PAL.white, 0.85, 0.3, 0.15, { p: [0, 0.8, -0.35] }, 0.06)
        .sphere(PAL.pink, 0.17, { p: [-0.22, 0.78, 0.05] }, 10)
        .sphere(PAL.cream, 0.17, { p: [0.22, 0.78, 0.05] }, 10)
        .sphere(PAL.butter, 0.14, { p: [0, 0.4, 0.62] }, 8)
        .mesh()
    );
    group.add(g);
    return g;
  });

  const tmp = new Vector3();
  const look = new Vector3();
  let u = REST;
  let phase: Phase = 'idle';
  let t = 0;
  let bob = 0;
  let shake = 0;
  let doneCtx: (() => void) | undefined;

  const place = (time: number): void => {
    cars.forEach((car, i) => {
      const uu = (((u - i * GAP) % 1) + 1) % 1;
      curve.getPointAt(uu, tmp);
      curve.getPointAt((uu + 0.004) % 1, look);
      car.position.copy(tmp);
      car.position.y +=
        0.12 + Math.sin(time * 3.2 + i * 1.3) * 0.045 * (phase === 'idle' ? 0.5 + bob : 0);
      car.position.y += shake * Math.sin(time * 60 + i * 2) * 0.05;
      car.lookAt(look.x, look.y + (car.position.y - tmp.y - 0.12), look.z);
    });
  };
  place(0);

  return {
    offset: 4.5,
    group,
    play(name, ctx): boolean {
      if (name === N.queue) {
        bob = 1;
        return true;
      }
      if (name === N.depart) {
        if (phase === 'idle') {
          phase = 'depart';
          t = 0;
        }
        return true;
      }
      if (name === N.retry) {
        if (phase === 'idle') {
          phase = 'retry';
          t = 0;
        }
        return true;
      }
      if (name === N.done) {
        if (phase === 'depart') {
          t = Math.max(t, 3);
          doneCtx = (): void => ctx.confetti();
        } else {
          ctx.confetti();
          ctx.bounce();
        }
        return true;
      }
      return false;
    },
    update(dt, time): void {
      bob = Math.max(0, bob - dt * 0.4);
      shake = 0;
      if (phase === 'depart') {
        t += dt;
        const k = t / 4.2;
        u = REST + (k < 1 ? k * 0.7 + ease(k) * 0.3 : 1);
        if (k >= 1) {
          u = REST;
          phase = 'idle';
          doneCtx?.();
          doneCtx = undefined;
        }
      } else if (phase === 'retry') {
        t += dt;
        if (t < 1.6) u = REST + (HILL - REST) * ease(t / 1.6);
        else if (t < 2.6) {
          u = HILL;
          shake = 1;
        } else if (t < 4.8) u = HILL - (HILL - REST) * ease((t - 2.6) / 2.2);
        else {
          u = REST;
          phase = 'idle';
        }
      }
      if (phase !== 'idle' || bob > 0 || Math.floor(time * 20) % 2 === 0) place(time);
    },
  };
};
