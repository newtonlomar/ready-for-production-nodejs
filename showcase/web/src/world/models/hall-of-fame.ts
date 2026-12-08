import { Color, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three';
import { Builder } from '../build.js';
import { PAL, instanceMat, vertexMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { ease, parseParam } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['hall-of-fame'];
const COLS = 4;
const ROWS = 3;
const PLAQUES = COLS * ROWS;
const GREEN = new Color(0x4fd18b);
const RED = new Color(0xff4d4d);
const OFF = new Color(0x8f8b99);
const TINTS = [PAL.coral, PAL.butter, PAL.sky, PAL.mint, PAL.lilac, PAL.pink, PAL.peach].map(
  (c) => new Color(c)
);

/** Painted wall with a marquee, name plaques and a 4-lamp pipeline traffic light. */
export const createHallOfFame: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.box(PAL.cream, 9.4, 0.28, 3.6, { p: [0, 0.14, 0] }, 0.1);
  b.box(PAL.lilac, 8.4, 3.6, 0.6, { p: [0, 2.05, -0.5] }, 0.25); // wall
  b.box(PAL.white, 7.8, 3.0, 0.1, { p: [0, 2.0, -0.18] }, 0.05);
  // Marquee header with bulbs.
  b.box(PAL.coral, 7.2, 1.0, 0.8, { p: [0, 4.35, -0.45] }, 0.3);
  for (let i = 0; i < 16; i++) {
    b.sphere(i % 2 ? PAL.butter : PAL.white, 0.1, { p: [-3.4 + i * 0.45, 4.1, -0.02] }, 8);
    b.sphere(i % 2 ? PAL.white : PAL.butter, 0.1, { p: [-3.4 + i * 0.45, 4.62, -0.02] }, 8);
  }
  b.box(PAL.butter, 3.2, 0.5, 0.1, { p: [0, 4.35, -0.02] }, 0.05);
  // Pillars with golden balls and a gantry for the pipeline lights.
  for (const x of [-4.4, 4.4]) {
    b.box(PAL.cream, 0.7, 4.4, 0.7, { p: [x, 2.3, -0.5] }, 0.2);
    b.sphere(PAL.butter, 0.42, { p: [x, 4.8, -0.5] }, 14);
  }
  b.box(PAL.ink, 3.2, 0.7, 0.3, { p: [0, 5.45, -0.5] }, 0.15);
  b.cyl(PAL.cream, 0.07, 0.07, 0.9, { p: [-1.2, 5.0, -0.5] }, 8);
  b.cyl(PAL.cream, 0.07, 0.07, 0.9, { p: [1.2, 5.0, -0.5] }, 8);
  group.add(b.mesh());

  // Plaques: one shared geometry, tinted per instance.
  const pb = new Builder().box(0xffffff, 1.4, 0.8, 0.12, {}, 0.05);
  pb.box(0x4a4560, 0.9, 0.08, 0.06, { p: [0, 0.12, 0.07] }, 0.02);
  pb.box(0x4a4560, 0.6, 0.08, 0.06, { p: [0, -0.06, 0.07] }, 0.02);
  pb.sphere(0xffd978, 0.1, { p: [0, 0.3, 0.07] }, 8);
  const plaques = new InstancedMesh(pb.geometry(), vertexMat, PLAQUES);
  plaques.castShadow = true;
  plaques.frustumCulled = false;
  group.add(plaques);

  const lamps = new InstancedMesh(new SphereGeometry(0.24, 12, 10), instanceMat, 4);
  lamps.frustumCulled = false;
  group.add(lamps);

  let shown = 8;
  let paintIdx = -1;
  let paintT = 0;
  let step = 0;
  let fail = false;
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const slot = (i: number): Vector3 =>
    p.set(((i % COLS) - (COLS - 1) / 2) * 1.8, 3.3 - Math.floor(i / COLS) * 0.9 - 0.2, -0.05);
  const layout = (): void => {
    for (let i = 0; i < PLAQUES; i++) {
      slot(i);
      let k = i < shown ? 1 : 0;
      if (i === paintIdx && paintT > 0) {
        const e = ease(1 - paintT / 1.3);
        k = e;
        p.y += (1 - e) * 1.2;
        p.z += (1 - e) * 0.6;
      }
      m.compose(p, q, s.setScalar(Math.max(0.0001, k)));
      plaques.setMatrixAt(i, m);
      plaques.setColorAt(i, TINTS[i % TINTS.length] as Color);
    }
    plaques.instanceMatrix.needsUpdate = true;
    if (plaques.instanceColor) plaques.instanceColor.needsUpdate = true;
  };
  const lampColors = (): void => {
    for (let i = 0; i < 4; i++) {
      const c = fail && i === Math.min(3, step) ? RED : i < step ? GREEN : OFF;
      lamps.setColorAt(i, c);
      m.compose(p.set(-0.9 + i * 0.6, 5.45, -0.28), q, s.setScalar(1));
      lamps.setMatrixAt(i, m);
    }
    lamps.instanceMatrix.needsUpdate = true;
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };
  layout();
  lampColors();

  return {
    offset: 4,
    group,
    play(name, ctx): boolean {
      if (name === N.paint) {
        paintIdx = shown % PLAQUES;
        shown = Math.min(PLAQUES, shown + 1);
        if (shown >= PLAQUES && paintIdx === 0) shown = 1;
        paintT = 1.3;
        ctx.confetti();
        ctx.bounce();
        return true;
      }
      const v = parseParam(name, 'pipeline');
      if (v !== null) {
        if (v === 'fail') {
          fail = true;
          ctx.flash(0xff4d4d);
        } else {
          fail = false;
          step = Math.max(0, Math.min(4, Math.round(Number(v)) || 0));
        }
        lampColors();
        return true;
      }
      return false;
    },
    update(dt): void {
      if (paintT > 0) {
        paintT = Math.max(0, paintT - dt);
        layout();
        if (paintT === 0) paintIdx = -1;
      }
    },
  };
};
