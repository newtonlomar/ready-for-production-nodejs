import { CatmullRomCurve3, Color, Group, TubeGeometry, Vector3 } from 'three';
import { Builder } from '../build.js';
import { PAL, vertexMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { Spring, plinth } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS.wristband;
const GLOW = new Color(0xffd978);

/** Counter, a giant wristband ring arch and a VIP rope between two stanchions. */
export const createWristband: ModelFactory = () => {
  const group = new Group();
  const b = plinth(new Builder());
  // Counter with a small striped awning and sample bands.
  const cx = 1.45;
  const cz = -1.1;
  b.box(PAL.lilac, 1.9, 1.1, 0.9, { p: [cx, 0.83, cz] }, 0.2);
  b.box(PAL.white, 2.1, 0.12, 1.1, { p: [cx, 1.45, cz] }, 0.05);
  b.box(PAL.window, 1.2, 0.5, 0.06, { p: [cx, 0.9, cz + 0.45] }, 0.03);
  for (let i = 0; i < 5; i++) {
    b.box(
      i % 2 ? PAL.white : PAL.pink,
      0.4,
      0.1,
      1.0,
      { p: [cx + (i - 2) * 0.4, 2.2, cz + 0.45], r: [0.3, 0, 0] },
      0.04
    );
  }
  [PAL.coral, PAL.mint, PAL.sky].forEach((c, i) => {
    b.torus(c, 0.12, 0.04, { p: [cx - 0.5 + i * 0.4, 1.55, cz + 0.2], r: [Math.PI / 2, 0, 0] });
  });
  // Arch feet and stanchions.
  const ax = -0.5;
  b.box(PAL.cream, 0.7, 0.3, 0.7, { p: [ax - 1.2, 0.43, 0.2] }, 0.1);
  b.box(PAL.cream, 0.7, 0.3, 0.7, { p: [ax + 1.2, 0.43, 0.2] }, 0.1);
  const px = [0.6, 2.0];
  for (const x of px) {
    b.cyl(PAL.cream, 0.28, 0.32, 0.1, { p: [x, 0.33, 1.7] }, 16);
    b.cyl(PAL.butter, 0.06, 0.06, 1.0, { p: [x, 0.83, 1.7] }, 10);
    b.sphere(PAL.butter, 0.14, { p: [x, 1.38, 1.7] }, 10);
  }
  group.add(b.mesh());

  // Ring arch (own material so it can glow).
  const ringMat = vertexMat.clone();
  ringMat.emissive = new Color(0x000000);
  const ring = new Group();
  ring.position.set(ax, 1.9, 0.2);
  const r = new Builder()
    .torus(PAL.pink, 1.2, 0.3, {})
    .torus(PAL.white, 1.2, 0.09, { p: [0, 0, 0.27] })
    .box(PAL.butter, 0.7, 0.34, 0.34, { p: [0, 1.2, 0] }, 0.1)
    .sphere(PAL.coral, 0.1, { p: [-0.18, 1.2, 0.2] }, 8)
    .sphere(PAL.coral, 0.1, { p: [0.18, 1.2, 0.2] }, 8);
  const ringMesh = r.mesh(ringMat);
  ring.add(ringMesh);
  group.add(ring);

  // VIP rope: pivots at the first stanchion, hooks onto the second.
  const rope = new Group();
  rope.position.set(px[0] ?? 0, 1.28, 1.7);
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(0.35, -0.2, 0),
    new Vector3(0.7, -0.27, 0),
    new Vector3(1.05, -0.2, 0),
    new Vector3(1.4, 0, 0),
  ]);
  rope.add(
    new Builder()
      .add(new TubeGeometry(curve, 20, 0.06, 6), PAL.coralDark)
      .sphere(PAL.butter, 0.09, {}, 8)
      .sphere(PAL.butter, 0.09, { p: [1.4, 0, 0] }, 8)
      .mesh()
  );
  group.add(rope);

  const ropeZ = new Spring(0, 0, 50, 5);
  const ropeY = new Spring(0, 0, 50, 5);
  let glow = 0;
  let wiggle = 0;

  return {
    group,
    play(name, ctx): boolean {
      if (name === N.issued) {
        glow = 1;
        ctx.confetti();
        return true;
      }
      if (name === N.vipOpen) {
        ropeZ.target = -0.55;
        ropeY.target = 0.5;
        return true;
      }
      if (name === N.vipDenied) {
        wiggle = 1;
        ropeZ.target = 0;
        ropeY.target = 0;
        ctx.flash(0xff4d4d);
        return true;
      }
      return false;
    },
    update(dt, time): void {
      if (glow > 0) {
        glow = Math.max(0, glow - dt * 0.55);
        const pulse = 0.5 + 0.5 * Math.sin(glow * 22);
        ringMat.emissive.copy(GLOW);
        ringMat.emissiveIntensity = glow * (0.35 + pulse * 0.65);
        ring.scale.setScalar(1 + glow * 0.06 * pulse);
        if (glow === 0) {
          ringMat.emissive.setRGB(0, 0, 0);
          ring.scale.setScalar(1);
        }
      }
      ring.rotation.y = Math.sin(time * 0.6) * 0.05;
      ropeZ.step(Math.min(dt, 0.03));
      ropeY.step(Math.min(dt, 0.03));
      let w = 0;
      if (wiggle > 0) {
        wiggle = Math.max(0, wiggle - dt * 1.2);
        w = Math.sin(wiggle * 45) * 0.25 * wiggle;
      }
      rope.rotation.z = ropeZ.x + w * 0.3;
      rope.rotation.y = ropeY.x + w;
    },
  };
};
