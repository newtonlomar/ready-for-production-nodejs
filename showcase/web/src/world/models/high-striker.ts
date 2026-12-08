import { Group } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { ease, parseParam } from './common.js';
import type { ModelFactory } from './types.js';

const TOP = 6.2;
const BOTTOM = 0.95;

/** Classic strength tester: mallet pad, tall scale, puck and a bell. */
export const createHighStriker: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.cyl(PAL.cream, 3.0, 3.1, 0.28, { p: [0, 0.14, 0] }, 40);
  b.box(PAL.coral, 2.6, 0.5, 1.6, { p: [0, 0.53, 0.3] }, 0.2);
  b.cyl(PAL.butter, 0.55, 0.55, 0.16, { p: [0.4, 0.86, 0.4] }, 20); // strike pad
  b.cyl(PAL.trunk, 0.07, 0.07, 1.6, { p: [-0.5, 1.1, 0.7], r: [0.2, 0, Math.PI / 2 - 0.5] }, 8);
  b.box(PAL.lilac, 0.55, 0.45, 0.45, { p: [-1.2, 1.5, 0.75], r: [0, 0, 0.5] }, 0.12);
  // Tower with a colourful scale.
  b.box(PAL.butter, 0.55, TOP + 0.9, 0.3, { p: [0, (TOP + 1.2) / 2 + 0.2, -0.2] }, 0.1);
  const cols = [PAL.mint, PAL.mint, PAL.butter, PAL.butter, PAL.peach, PAL.coral, PAL.coral];
  for (let i = 0; i < 12; i++) {
    const y = 1.0 + i * 0.46;
    b.box(
      cols[Math.min(cols.length - 1, Math.floor(i / 1.8))] as number,
      0.34,
      0.14,
      0.08,
      { p: [0, y, -0.02] },
      0.03
    );
    b.box(PAL.white, i % 2 ? 0.2 : 0.42, 0.04, 0.05, { p: [0.28, y - 0.2, -0.02] }, 0.015);
  }
  b.sphere(PAL.coral, 0.45, { p: [0, TOP + 1.0, -0.2] }, 16);
  b.cyl(PAL.cream, 0.04, 0.04, 0.5, { p: [0.45, TOP + 0.2, -0.2] }, 6);
  b.cyl(PAL.cream, 0.04, 0.04, 0.5, { p: [-0.45, TOP + 0.2, -0.2] }, 6);
  group.add(b.mesh());

  const puck = new Group();
  puck.add(
    new Builder()
      .sphere(PAL.pink, 0.34, {}, 14)
      .torus(PAL.white, 0.3, 0.06, { r: [Math.PI / 2, 0, 0] })
      .mesh()
  );
  puck.position.set(0, BOTTOM, 0.05);
  group.add(puck);

  const bell = new Group();
  bell.position.set(0, TOP + 0.25, -0.2);
  bell.add(
    new Builder()
      .cyl(PAL.butter, 0.12, 0.42, 0.55, { p: [0, 0, 0] }, 16)
      .sphere(PAL.coralDark, 0.1, { p: [0, -0.32, 0] }, 8)
      .mesh()
  );
  group.add(bell);

  let phase = 0; // 0 idle, 1 rising, 2 hold, 3 falling
  let t = 0;
  let target = BOTTOM;
  let ring = 0;
  let rings = false;
  let confettiCtx: (() => void) | undefined;

  return {
    offset: 1.5,
    group,
    play(name, ctx): boolean {
      const v = parseParam(name, 'striker');
      if (v === null) return false;
      const pct = Math.max(0, Math.min(100, Number(v) || 0));
      target = BOTTOM + (TOP - BOTTOM) * (pct / 100);
      rings = pct >= 90;
      phase = 1;
      t = 0;
      confettiCtx = (): void => {
        ctx.confetti();
        ctx.bounce();
      };
      return true;
    },
    update(dt, time): void {
      if (phase === 1) {
        t += dt;
        puck.position.y = BOTTOM + (target - BOTTOM) * ease(t / 1.1);
        if (t >= 1.1) {
          phase = 2;
          t = 0;
          if (rings) {
            ring = 1;
            confettiCtx?.();
          }
        }
      } else if (phase === 2) {
        t += dt;
        if (t > 0.5) {
          phase = 3;
          t = 0;
        }
      } else if (phase === 3) {
        t += dt;
        const k = Math.min(1, t / 0.9);
        puck.position.y = BOTTOM + (target - BOTTOM) * (1 - k * k);
        if (k >= 1) {
          phase = 0;
          puck.position.y = BOTTOM;
        }
      }
      ring = Math.max(0, ring - dt * 0.7);
      bell.rotation.z = Math.sin(time * 40) * 0.35 * ring;
      bell.position.y = TOP + 0.25 + Math.abs(Math.sin(time * 20)) * 0.08 * ring;
    },
  };
};
