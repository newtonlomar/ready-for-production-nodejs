import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  BoxGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { Builder } from '../build.js';
import { PAL, instanceMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { mulberry32 } from '../util.js';
import { plinth } from './common.js';
import type { ModelFactory } from './types.js';

const KERNELS = 44;
const N = STATION_ANIMATIONS.popcorn;
const GREY = new Color(0x9a9399);

/** Striped popcorn cart with a glass box full of popcorn and a heat lamp. */
export const createPopcorn: ModelFactory = () => {
  const group = new Group();
  const b = plinth(new Builder());
  // Cart body with stripes, wheels, handle.
  b.box(PAL.white, 2.8, 1.0, 1.6, { p: [0, 1.1, 0] }, 0.2);
  for (let i = 0; i < 7; i++) {
    if (i % 2 === 0) {
      b.box(PAL.coral, 0.3, 0.98, 0.06, { p: [(i - 3) * 0.4, 1.1, 0.8] }, 0.03);
      b.box(PAL.coral, 0.3, 0.98, 0.06, { p: [(i - 3) * 0.4, 1.1, -0.8] }, 0.03);
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      b.box(PAL.coral, 0.06, 0.98, 0.3, { p: [s * 1.4, 1.1, (i - 1) * 0.55] }, 0.03);
    }
    b.cyl(PAL.lilac, 0.5, 0.5, 0.2, { p: [s * 1.5, 0.78, 0.1], r: [0, 0, Math.PI / 2] }, 24);
    b.cyl(PAL.cream, 0.2, 0.2, 0.24, { p: [s * 1.5, 0.78, 0.1], r: [0, 0, Math.PI / 2] }, 12);
  }
  b.box(PAL.lilac, 1.8, 0.1, 0.1, { p: [0, 1.1, -1.3] }, 0.04);
  b.box(PAL.butter, 2.6, 0.14, 1.4, { p: [0, 1.67, 0] }, 0.06);
  // Glass-box frame.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(PAL.coral, 0.12, 1.25, 0.12, { p: [sx * 1.15, 2.3, sz * 0.58] }, 0.04);
    }
  }
  // Open rim so the popcorn stays visible from above.
  for (const sz of [-1, 1]) b.box(PAL.coral, 2.5, 0.12, 0.12, { p: [0, 2.94, sz * 0.58] }, 0.04);
  for (const sx of [-1, 1]) b.box(PAL.coral, 0.12, 0.12, 1.2, { p: [sx * 1.15, 2.94, 0] }, 0.04);
  // Heat lamp.
  b.cyl(PAL.cream, 0.04, 0.04, 1.3, { p: [1.15, 3.2, -0.58] }, 8);
  b.cyl(PAL.coral, 0.12, 0.5, 0.32, { p: [1.15, 3.85, -0.58] }, 20);
  b.sphere(PAL.butter, 0.16, { p: [1.15, 3.6, -0.58] }, 10);
  // Spilled kernels on the ground.
  for (let i = 0; i < 5; i++) {
    b.sphere(
      i % 2 ? PAL.white : PAL.butter,
      0.1,
      { p: [-0.8 + i * 0.35, 0.36, 1.6 + (i % 2) * 0.15] },
      8
    );
  }
  group.add(b.mesh());

  // Glass.
  const glass = new Mesh(
    new BoxGeometry(2.3, 1.22, 1.2),
    new MeshStandardMaterial({
      color: 0xd9f1ff,
      roughness: 0.2,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  glass.position.set(0, 2.3, 0);
  group.add(glass);

  // Kernels.
  const rnd = mulberry32(77);
  const base: Vector3[] = [];
  const phase: number[] = [];
  const kernels = new InstancedMesh(new SphereGeometry(0.17, 8, 6), instanceMat, KERNELS);
  kernels.castShadow = true;
  const white = new Color(PAL.white);
  const butter = new Color(PAL.butter);
  for (let i = 0; i < KERNELS; i++) {
    const x = (rnd() - 0.5) * 2.0;
    const z = (rnd() - 0.5) * 0.9;
    const mound = 1.8 + (1 - Math.min(1, Math.hypot(x / 1.1, z / 0.5))) * 0.45;
    base.push(new Vector3(x, mound + rnd() * 0.1, z));
    phase.push(rnd() * 6.28);
    kernels.setColorAt(i, i % 3 ? white : butter);
  }
  group.add(kernels);

  // Steam puff.
  const steamMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const steam = new InstancedMesh(new SphereGeometry(0.2, 10, 8), steamMat, 7);
  steam.visible = false;
  group.add(steam);

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const sc = new Vector3();
  const staleSet = new Set<number>();
  for (let i = 0; i < KERNELS; i += 3) staleSet.add(i);
  let popping = 0; // seconds remaining (looping until ready)
  let popClock = 0;
  let steamT = 0;
  let staleT = 0;
  let dirty = false;

  const layout = (jump: number, sink: number): void => {
    for (let i = 0; i < KERNELS; i++) {
      const bs = base[i] as Vector3;
      const s = Math.sin(popClock * 9 + (phase[i] as number));
      const h = jump > 0 ? Math.abs(s) * 0.55 * jump : 0;
      const drop = staleSet.has(i) ? sink : 0;
      p.set(bs.x + Math.sin(popClock * 5 + i) * 0.05 * jump, Math.max(1.7, bs.y + h - drop), bs.z);
      m.compose(p, q, sc.setScalar(1 + (jump > 0 ? Math.abs(s) * 0.15 : 0)));
      kernels.setMatrixAt(i, m);
    }
    kernels.instanceMatrix.needsUpdate = true;
  };
  layout(0, 0);

  const setStaleColors = (stale: boolean): void => {
    for (let i = 0; i < KERNELS; i++) {
      const c = stale && staleSet.has(i) ? GREY : i % 3 ? white : butter;
      kernels.setColorAt(i, c);
    }
    if (kernels.instanceColor) kernels.instanceColor.needsUpdate = true;
  };

  return {
    group,
    play(name, ctx): boolean {
      if (name === N.popping) {
        popping = 30;
        return true;
      }
      if (name === N.ready) {
        popping = 0;
        steamT = 1.8;
        dirty = true;
        ctx.bounce();
        ctx.confetti();
        return true;
      }
      if (name === N.stale) {
        staleT = 2.6;
        setStaleColors(true);
        return true;
      }
      return false;
    },
    update(dt): void {
      if (popping > 0) {
        popping -= dt;
        popClock += dt;
        layout(1, 0);
      } else if (staleT > 0) {
        staleT -= dt;
        popClock += dt;
        const k = Math.sin(Math.min(1, (2.6 - staleT) / 0.5) * Math.PI * 0.5);
        const out = staleT < 0.6 ? staleT / 0.6 : 1;
        layout(0, 0.25 * k * out);
        if (staleT <= 0) {
          setStaleColors(false);
          layout(0, 0);
        }
      } else if (dirty) {
        dirty = false;
        layout(0, 0);
      }
      if (steamT > 0) {
        steamT -= dt;
        const u = 1 - Math.max(0, steamT) / 1.8;
        steam.visible = steamT > 0;
        steamMat.opacity = 0.7 * (1 - u);
        for (let i = 0; i < 7; i++) {
          p.set(0.3 * Math.sin(i * 2.1) + 0.2, 3.1 + u * 1.6 + i * 0.12, 0.25 * Math.cos(i * 1.7));
          m.compose(p, q, sc.setScalar(0.7 + u * 1.3 + i * 0.05));
          steam.setMatrixAt(i, m);
        }
        steam.instanceMatrix.needsUpdate = true;
      }
    },
  };
};
