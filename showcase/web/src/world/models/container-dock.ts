import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  BoxGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { Builder } from '../build.js';
import { PAL, mat, vertexMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { ease, parseParam } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['container-dock'];
const CW = 2.4;
const CH = 1.05;
const SLOT_X = [-2.6, 0, 2.6];
const COLORS = [PAL.coral, PAL.sky, PAL.butter, PAL.mint, PAL.lilac, PAL.peach, PAL.pink].map(
  (c) => new Color(c)
);
const BEAM_Y = 5.6;

type Slot = { x: number; y: number };
// 0..2 bottom row, 3..4 middle row (slot at x=2.6 is free), 5 = incoming container.
const SLOTS: Slot[] = [
  { x: SLOT_X[0] as number, y: 0.28 + CH / 2 },
  { x: SLOT_X[1] as number, y: 0.28 + CH / 2 },
  { x: SLOT_X[2] as number, y: 0.28 + CH / 2 },
  { x: SLOT_X[0] as number, y: 0.28 + CH * 1.5 },
  { x: SLOT_X[1] as number, y: 0.28 + CH * 1.5 },
  { x: 5.2, y: 0.28 + CH / 2 },
];
const TARGET: Slot = { x: SLOT_X[2] as number, y: 0.28 + CH * 1.5 };

/** Stack of ribbed pastel containers and a gantry crane that loads another one. */
export const createContainerDock: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.box(PAL.cream, 14.4, 0.28, 5.2, { p: [1.1, 0.14, 0] }, 0.1);
  // Gantry frame.
  for (const x of [-4.5, 6.6]) {
    for (const z of [-1.7, 1.7])
      b.box(PAL.lilac, 0.35, BEAM_Y, 0.35, { p: [x, BEAM_Y / 2 + 0.2, z] }, 0.1);
  }
  for (const z of [-1.7, 1.7])
    b.box(PAL.lilac, 11.4, 0.4, 0.4, { p: [1.05, BEAM_Y + 0.2, z] }, 0.12);
  b.box(PAL.coral, 0.4, 0.4, 3.8, { p: [-4.5, BEAM_Y + 0.2, 0] }, 0.12);
  b.box(PAL.coral, 0.4, 0.4, 3.8, { p: [6.6, BEAM_Y + 0.2, 0] }, 0.12);
  b.box(PAL.butter, 1.2, 1.0, 1.0, { p: [-4.5, BEAM_Y + 0.9, 1.7] }, 0.25); // cab
  group.add(b.mesh());

  // Containers share one ribbed geometry; colours come from the instances.
  const cb = new Builder().box(0xffffff, CW, CH, 1.0, {}, 0.07);
  for (let i = 0; i < 9; i++) {
    const x = -CW / 2 + 0.2 + i * ((CW - 0.4) / 8);
    cb.box(0xd9d2e0, 0.07, CH - 0.08, 1.06, { p: [x, 0, 0] }, 0.02);
  }
  cb.box(0xbdb5c9, 0.15, CH, 1.08, { p: [CW / 2 - 0.05, 0, 0] }, 0.03);
  const cont = new InstancedMesh(cb.geometry(), vertexMat, SLOTS.length);
  cont.castShadow = true;
  cont.frustumCulled = false;
  group.add(cont);

  // Trolley with spreader and cable.
  const trolley = new Group();
  trolley.add(
    new Builder().box(PAL.coral, 1.1, 0.5, 1.2, { p: [0, BEAM_Y + 0.7, 0] }, 0.15).mesh()
  );
  const spreader = new Mesh(
    new Builder().box(PAL.butter, 2.2, 0.2, 0.9, {}, 0.08).geometry(),
    vertexMat
  );
  spreader.castShadow = true;
  trolley.add(spreader);
  const cable = new Mesh(new BoxGeometry(0.08, 1, 0.08), mat(PAL.ink));
  trolley.add(cable);
  group.add(trolley);

  const hl = { idx: -1, t: 0 };
  let loaded = false;
  let t = -1;
  const home = 5.2;
  const m = new Matrix4();
  const q = new Quaternion();
  const sc = new Vector3(1, 1, 1);
  const p = new Vector3();
  const c = new Color();
  const colorize = (): void => {
    for (let i = 0; i < SLOTS.length; i++) {
      c.copy(COLORS[i % COLORS.length] as Color);
      if (i === hl.idx && hl.t > 0) c.multiplyScalar(1.25 + Math.sin(hl.t * 14) * 0.45);
      cont.setColorAt(i, c);
    }
    if (cont.instanceColor) cont.instanceColor.needsUpdate = true;
  };
  colorize();

  const layout = (hookX: number, hookY: number, carrying: boolean): void => {
    for (let i = 0; i < SLOTS.length; i++) {
      const s =
        i === 5
          ? carrying
            ? { x: hookX, y: hookY - 0.65 }
            : loaded
              ? TARGET
              : (SLOTS[5] as Slot)
          : (SLOTS[i] as Slot);
      const pulse = i === hl.idx && hl.t > 0 ? 1 + Math.sin(hl.t * 14) * 0.04 : 1;
      p.set(s.x, s.y, 0);
      m.compose(p, q, sc.set(pulse, pulse, pulse));
      cont.setMatrixAt(i, m);
    }
    cont.instanceMatrix.needsUpdate = true;
    trolley.position.x = hookX;
    spreader.position.set(0, hookY, 0);
    const len = BEAM_Y + 0.5 - hookY;
    cable.scale.y = len;
    cable.position.set(0, hookY + len / 2, 0);
  };
  layout(home, BEAM_Y - 1.2, false);

  return {
    offset: 5,
    group,
    play(name, ctx): boolean {
      const h = parseParam(name, 'container-highlight');
      if (h !== null) {
        hl.idx = Math.max(0, Math.min(SLOTS.length - 1, Math.round(Number(h)) || 0));
        hl.t = 2.2;
        return true;
      }
      if (name === N.load) {
        loaded = false;
        t = 0;
        ctx.bounce();
        return true;
      }
      return false;
    },
    update(dt): void {
      if (hl.t > 0) {
        hl.t -= dt;
        colorize();
        if (t < 0) layout(home, BEAM_Y - 1.2, false);
      }
      if (t < 0) return;
      t += dt;
      const up = BEAM_Y - 1.2;
      const low = 0.28 + CH + 0.4;
      let x = home;
      let y: number;
      let carrying = false;
      if (t < 1) y = up + (low - up) * ease(t);
      else if (t < 1.9) {
        y = low;
        carrying = t > 1.15;
      } else if (t < 2.8) {
        y = low + (up - low) * ease((t - 1.9) / 0.9);
        carrying = true;
      } else if (t < 4.2) {
        x = home + (TARGET.x - home) * ease((t - 2.8) / 1.4);
        y = up;
        carrying = true;
      } else if (t < 5.1) {
        x = TARGET.x;
        const tgtLow = TARGET.y + CH / 2 + 0.7;
        y = up + (tgtLow - up) * ease((t - 4.2) / 0.9);
        carrying = true;
      } else if (t < 6.0) {
        x = TARGET.x;
        loaded = true;
        y = TARGET.y + CH / 2 + 0.7 + (up - (TARGET.y + CH / 2 + 0.7)) * ease((t - 5.1) / 0.9);
      } else if (t < 7.4) {
        loaded = true;
        x = TARGET.x + (home - TARGET.x) * ease((t - 6.0) / 1.4);
        y = up;
      } else {
        t = -1;
        loaded = true;
        layout(home, up, false);
        return;
      }
      layout(x, y, carrying);
    },
  };
};
