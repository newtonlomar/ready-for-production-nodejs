import { Color, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['safety-inspection'];
const IDLE = new Color(0xc9c3d4);
const GREEN = new Color(0x4fd18b);
const RED = new Color(0xff4d4d);

/** Hangar with a crash-test lane, a checklist board, a status lamp and a robot inspector. */
export const createSafetyInspection: ModelFactory = () => {
  const group = new Group();
  const b = new Builder();
  b.cyl(PAL.cream, 4.6, 4.8, 0.28, { p: [0, 0.14, 0] }, 48);
  // Hangar: two walls and a rounded roof, open front.
  b.box(PAL.peach, 0.5, 2.6, 3.4, { p: [-1.8, 1.55, -1.6] }, 0.2);
  b.box(PAL.peach, 0.5, 2.6, 3.4, { p: [1.8, 1.55, -1.6] }, 0.2);
  b.box(PAL.peach, 4.1, 2.6, 0.5, { p: [0, 1.55, -3.1] }, 0.2);
  b.cyl(
    PAL.coral,
    2.15,
    2.15,
    3.6,
    { p: [0, 2.85, -1.6], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.55] },
    32
  );
  b.box(PAL.white, 3.2, 0.3, 0.2, { p: [0, 2.3, 0.3] }, 0.08);
  // Crash-test lane with hazard stripes and a test wall.
  b.box(PAL.window, 1.8, 0.06, 5.2, { p: [0, 0.31, 1.6] }, 0.02);
  for (let i = 0; i < 9; i++)
    b.box(PAL.butter, 1.5, 0.07, 0.25, { p: [0, 0.34, -0.8 + i * 0.6] }, 0.02);
  b.box(PAL.coral, 2.2, 1.0, 0.35, { p: [0, 0.78, 4.4] }, 0.12);
  for (let i = 0; i < 4; i++)
    b.box(PAL.white, 0.3, 1.02, 0.37, { p: [-0.9 + i * 0.6, 0.78, 4.4] }, 0.04);
  // Test car with dummy.
  b.box(PAL.sky, 1.0, 0.45, 1.5, { p: [0, 0.62, 2.6] }, 0.2);
  b.box(PAL.sky2, 0.8, 0.35, 0.7, { p: [0, 1.0, 2.5] }, 0.12);
  b.sphere(PAL.butter, 0.2, { p: [0, 1.3, 2.5] }, 10);
  // Lamp post and board stand.
  b.cyl(PAL.cream, 0.08, 0.1, 2.6, { p: [-3.0, 1.6, 1.4] }, 8);
  b.cyl(PAL.cream, 0.06, 0.06, 1.7, { p: [2.7, 1.1, 0.4] }, 8);
  b.cyl(PAL.cream, 0.06, 0.06, 1.7, { p: [3.9, 1.1, 0.4] }, 8);
  group.add(b.mesh());

  const lampMat = new MeshStandardMaterial({ color: IDLE, emissive: IDLE, emissiveIntensity: 0.3 });
  const lamp = new Mesh(new SphereGeometry(0.4, 16, 12), lampMat);
  lamp.position.set(-3.0, 3.1, 1.4);
  group.add(lamp);

  // Checklist board (shakes on failure).
  const board = new Group();
  board.position.set(3.3, 0, 0.4);
  const bb = new Builder().box(PAL.white, 2.4, 1.9, 0.18, { p: [0, 2.3, 0] }, 0.08);
  bb.box(PAL.lilac, 2.6, 0.3, 0.22, { p: [0, 3.3, 0] }, 0.08);
  for (let i = 0; i < 4; i++) {
    bb.box(PAL.window, 0.28, 0.28, 0.06, { p: [-0.8, 2.85 - i * 0.45, 0.12] }, 0.04);
    bb.box(PAL.ink, 1.2, 0.08, 0.05, { p: [0.15, 2.85 - i * 0.45, 0.12] }, 0.02);
  }
  board.add(bb.mesh());
  const check = new Group();
  check.position.set(-0.8, 2.3, 0.2);
  check.add(
    new Builder()
      .box(PAL.mint, 0.18, 0.5, 0.1, { p: [-0.12, 0, 0], r: [0, 0, 0.8] }, 0.05)
      .box(PAL.mint, 0.18, 1.0, 0.1, { p: [0.2, 0.2, 0], r: [0, 0, -0.7] }, 0.05)
      .mesh()
  );
  const cross = new Group();
  cross.position.set(-0.8, 2.3, 0.2);
  cross.add(
    new Builder()
      .box(0xff6b6b, 0.18, 1.0, 0.1, { r: [0, 0, 0.8] }, 0.05)
      .box(0xff6b6b, 0.18, 1.0, 0.1, { r: [0, 0, -0.8] }, 0.05)
      .mesh()
  );
  check.visible = false;
  cross.visible = false;
  board.add(check, cross);
  group.add(board);

  // Robot inspector with clipboard.
  const robot = new Group();
  robot.position.set(-1.9, 0.28, 2.6);
  robot.add(
    new Builder()
      .box(PAL.mint, 0.7, 0.8, 0.55, { p: [0, 0.75, 0] }, 0.2)
      .box(PAL.cream, 0.55, 0.45, 0.5, { p: [0, 1.4, 0] }, 0.15)
      .sphere(PAL.ink, 0.07, { p: [-0.13, 1.45, 0.26] }, 8)
      .sphere(PAL.ink, 0.07, { p: [0.13, 1.45, 0.26] }, 8)
      .cyl(PAL.cream, 0.025, 0.025, 0.4, { p: [0, 1.85, 0] }, 6)
      .sphere(PAL.coral, 0.08, { p: [0, 2.05, 0] }, 8)
      .box(PAL.mint, 0.18, 0.6, 0.18, { p: [-0.45, 0.8, 0.1], r: [0.5, 0, 0] }, 0.07)
      .box(PAL.white, 0.5, 0.65, 0.06, { p: [0.55, 0.95, 0.3], r: [0.2, 0, 0.1] }, 0.03)
      .box(PAL.mint, 0.18, 0.6, 0.18, { p: [0.45, 0.8, 0.1], r: [0.5, 0, 0] }, 0.07)
      .cyl(PAL.ink, 0.22, 0.22, 0.16, { p: [0, 0.2, 0] }, 12)
      .mesh()
  );
  group.add(robot);

  let shakeT = 0;
  let verdict = 0;
  return {
    offset: 2.5,
    group,
    play(name, ctx): boolean {
      if (name === N.pass) {
        lampMat.color.copy(GREEN);
        lampMat.emissive.copy(GREEN);
        lampMat.emissiveIntensity = 1;
        check.visible = true;
        cross.visible = false;
        verdict = 1;
        ctx.confetti();
        ctx.bounce();
        return true;
      }
      if (name === N.fail) {
        lampMat.color.copy(RED);
        lampMat.emissive.copy(RED);
        lampMat.emissiveIntensity = 1;
        check.visible = false;
        cross.visible = true;
        verdict = -1;
        shakeT = 1;
        ctx.flash(0xff4d4d);
        return true;
      }
      return false;
    },
    update(dt, time): void {
      robot.position.y = 0.28 + Math.abs(Math.sin(time * 2.4)) * 0.06 * (verdict >= 0 ? 1 : 2);
      robot.rotation.y = 0.5 + Math.sin(time * 0.8) * 0.25;
      if (shakeT > 0) {
        shakeT = Math.max(0, shakeT - dt * 1.2);
        board.rotation.z = Math.sin(shakeT * 45) * 0.12 * shakeT;
      } else board.rotation.z = 0;
      if (verdict > 0) lampMat.emissiveIntensity = 0.8 + Math.sin(time * 5) * 0.2;
    },
  };
};
