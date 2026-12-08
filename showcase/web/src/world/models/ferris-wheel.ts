import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { Builder } from '../build.js';
import { PAL, vertexMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { parseParam } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['ferris-wheel'];
const GONDOLAS = 8;
const R = 3.7;
const CY = 4.5;
const BASE = [
  PAL.coral,
  PAL.butter,
  PAL.sky,
  PAL.mint,
  PAL.lilac,
  PAL.pink,
  PAL.peach,
  PAL.sky2,
].map((c) => new Color(c));
const DIM = new Color(0x8f8b99);

/** Big wheel with 8 upright gondolas that can be lit or dimmed. */
export const createFerrisWheel: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.cyl(PAL.cream, 5.0, 5.2, 0.28, { p: [0, 0.14, 0] }, 48);
  for (const z of [-0.7, 0.7]) {
    b.box(
      PAL.lilac,
      0.35,
      CY + 0.2,
      0.35,
      { p: [-2.0, (CY + 0.5) / 2, z], r: [0, 0, -0.43] },
      0.12
    );
    b.box(PAL.lilac, 0.35, CY + 0.2, 0.35, { p: [2.0, (CY + 0.5) / 2, z], r: [0, 0, 0.43] }, 0.12);
  }
  b.cyl(PAL.cream, 0.3, 0.3, 1.8, { p: [0, CY, 0], r: [Math.PI / 2, 0, 0] }, 16);
  b.box(PAL.coral, 1.2, 0.4, 0.5, { p: [0, 0.48, 3.4] }, 0.12); // ticket step
  group.add(b.mesh());

  // Wheel: two rims plus spokes (rotates).
  const wheel = new Group();
  wheel.position.set(0, CY, 0);
  const w = new Builder();
  for (const z of [-0.65, 0.65]) {
    w.torus(PAL.pink, R, 0.13, { p: [0, 0, z] });
    w.torus(PAL.white, R * 0.55, 0.07, { p: [0, 0, z] });
    for (let i = 0; i < 8; i++) {
      w.box(PAL.white, 0.08, R * 2, 0.08, { p: [0, 0, z], r: [0, 0, (i / 8) * Math.PI] }, 0.03);
    }
  }
  w.sphere(PAL.butter, 0.45, { p: [0, 0, 0] }, 14);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    w.sphere(PAL.butter, 0.1, { p: [Math.cos(a) * R, Math.sin(a) * R, 0.78] }, 8);
  }
  wheel.add(w.mesh());
  group.add(wheel);

  // Gondolas: one instanced mesh, always upright, tinted per instance.
  const gGeo = new Builder()
    .box(0xffffff, 0.8, 0.7, 0.9, { p: [0, -0.75, 0] }, 0.2)
    .box(0xe9e4ef, 0.9, 0.12, 1.0, { p: [0, -0.32, 0] }, 0.05)
    .cyl(0xe9e4ef, 0.03, 0.03, 0.5, { p: [0, -0.1, 0] }, 6)
    .geometry();
  const gondolas = new InstancedMesh(gGeo, vertexMat, GONDOLAS);
  gondolas.castShadow = true;
  gondolas.frustumCulled = false;
  group.add(gondolas);

  const lit = new Array<boolean>(GONDOLAS).fill(true);
  let flashIdx = -1;
  let flashT = 0;
  let angle = 0;
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3(1, 1, 1);
  const c = new Color();
  const colorize = (): void => {
    for (let i = 0; i < GONDOLAS; i++) {
      c.copy(lit[i] ? (BASE[i] as Color) : DIM);
      if (i === flashIdx && flashT > 0)
        c.set(0xffffff).multiplyScalar(1.6 + Math.sin(flashT * 30) * 0.5);
      gondolas.setColorAt(i, c);
    }
    if (gondolas.instanceColor) gondolas.instanceColor.needsUpdate = true;
  };
  colorize();

  return {
    offset: 3.5,
    group,
    play(name, ctx): boolean {
      const n = parseParam(name, 'gondolas');
      if (n !== null) {
        const count = Math.max(0, Math.min(GONDOLAS, Math.round(Number(n))));
        for (let i = 0; i < GONDOLAS; i++) lit[i] = i < count;
        colorize();
        return true;
      }
      if (name === N.event) {
        const on = lit.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
        flashIdx = on.length ? (on[Math.floor(Math.random() * on.length)] as number) : 0;
        flashT = 1.6;
        ctx.confetti();
        return true;
      }
      return false;
    },
    update(dt): void {
      angle += dt * 0.16;
      wheel.rotation.z = angle;
      for (let i = 0; i < GONDOLAS; i++) {
        const a = angle + (i / GONDOLAS) * Math.PI * 2;
        p.set(Math.cos(a) * R, CY + Math.sin(a) * R, 0);
        m.compose(p, q, s);
        gondolas.setMatrixAt(i, m);
      }
      gondolas.instanceMatrix.needsUpdate = true;
      if (flashT > 0) {
        flashT -= dt;
        if (flashT <= 0) flashIdx = -1;
        colorize();
      }
    },
  };
};
