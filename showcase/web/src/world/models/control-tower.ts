import { Color, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three';
import { Builder } from '../build.js';
import { PAL, instanceMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { parseParam } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['control-tower'];
const PODS = 8;
const RING_R = 3.3;
const GREEN = new Color(0x4fd18b);
const GREY = new Color(0x9a95a6);
const AMBER = new Color(0xffb347);

/** Airport-style tower with a rotating radar dish and a ring of 8 pod lamps. */
export const createControlTower: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.cyl(PAL.cream, 4.6, 4.8, 0.28, { p: [0, 0.14, 0] }, 48);
  b.cyl(PAL.white, 1.0, 1.25, 5.2, { p: [0, 2.9, 0] }, 24);
  for (let i = 0; i < 3; i++) b.cyl(PAL.mint, 1.04, 1.04, 0.35, { p: [0, 1.4 + i * 1.5, 0] }, 24);
  b.cyl(PAL.mint, 2.0, 1.4, 0.5, { p: [0, 5.75, 0] }, 28);
  b.cyl(PAL.window, 1.9, 1.9, 1.0, { p: [0, 6.5, 0] }, 28);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.box(PAL.white, 0.12, 1.0, 0.12, { p: [Math.cos(a) * 1.92, 6.5, Math.sin(a) * 1.92] }, 0.04);
  }
  b.cyl(PAL.coral, 0.3, 2.3, 0.6, { p: [0, 7.3, 0] }, 28);
  b.cyl(PAL.cream, 0.08, 0.08, 0.8, { p: [0, 7.9, 0] }, 8);
  // Pod ring: low circular platform with posts.
  b.torus(PAL.lilac, RING_R, 0.1, { p: [0, 0.65, 0], r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < PODS; i++) {
    const a = (i / PODS) * Math.PI * 2;
    b.cyl(PAL.lilac, 0.07, 0.07, 0.4, { p: [Math.cos(a) * RING_R, 0.45, Math.sin(a) * RING_R] }, 8);
  }
  group.add(b.mesh());

  const dish = new Group();
  dish.position.set(0, 8.3, 0);
  dish.add(
    new Builder()
      .cyl(PAL.cream, 0.1, 0.1, 0.5, { p: [0, -0.1, 0] }, 8)
      .cyl(PAL.white, 1.1, 0.2, 0.3, { p: [0, 0.25, 0], r: [0.5, 0, 0] }, 24)
      .cyl(PAL.coral, 0.05, 0.05, 0.9, { p: [0, 0.65, 0.4], r: [0.5, 0, 0] }, 6)
      .sphere(PAL.butter, 0.12, { p: [0, 1.0, 0.65] }, 8)
      .mesh()
  );
  group.add(dish);

  const lamps = new InstancedMesh(new SphereGeometry(0.3, 12, 10), instanceMat, PODS);
  lamps.frustumCulled = false;
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  for (let i = 0; i < PODS; i++) {
    const a = (i / PODS) * Math.PI * 2;
    m.compose(p.set(Math.cos(a) * RING_R, 0.95, Math.sin(a) * RING_R), q, new Vector3(1, 1, 1));
    lamps.setMatrixAt(i, m);
  }
  group.add(lamps);

  const state: Color[] = Array.from({ length: PODS }, () => GREEN.clone());
  let restartIdx = -1;
  let restartT = 0;
  const apply = (): void => {
    for (let i = 0; i < PODS; i++) lamps.setColorAt(i, state[i] as Color);
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };
  apply();

  return {
    offset: 3,
    group,
    play(name, ctx): boolean {
      const v = parseParam(name, 'pods');
      if (v !== null) {
        const [r, t] = v.split('/').map((x) => Number(x));
        const total = Math.max(0, Math.min(PODS, Math.round(t ?? PODS)));
        const ready = Math.max(0, Math.min(total, Math.round(r ?? 0)));
        for (let i = 0; i < PODS; i++) {
          const target = i < ready ? GREEN : GREY;
          (state[i] as Color).copy(i >= total ? new Color(0x4a4560) : target);
        }
        apply();
        return true;
      }
      if (name === N.restart) {
        const down = state.map((c, i) => (c.equals(GREEN) ? -1 : i)).filter((i) => i >= 0);
        restartIdx = down.length ? (down[0] as number) : 0;
        restartT = 2.2;
        ctx.flash(0xffb347);
        return true;
      }
      return false;
    },
    update(dt, time): void {
      dish.rotation.y = time * 0.9;
      if (restartT > 0) {
        restartT -= dt;
        const c = state[restartIdx] as Color;
        if (restartT > 0.7) c.copy(Math.floor(restartT * 5) % 2 === 0 ? AMBER : GREY);
        else c.copy(GREEN);
        apply();
      }
    },
  };
};
