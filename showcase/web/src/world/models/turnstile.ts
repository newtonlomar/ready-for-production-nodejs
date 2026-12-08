import { Color, Group, Mesh, MeshStandardMaterial } from 'three';
import { Builder } from '../build.js';
import { PAL } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { Spring, plinth } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS.turnstile;
const GREEN = new Color(0x4fd18b);
const RED = new Color(0xff4d4d);
const UNITS = [-1.1, 1.1];

/** Classic pair of 3-arm turnstiles with a visitor counter behind them. */
export const createTurnstile: ModelFactory = () => {
  const group = new Group();
  const b = plinth(new Builder());
  // Side walls and housings.
  for (const x of [-2.15, 0, 2.15]) {
    b.box(PAL.cream, x === 0 ? 0.3 : 0.28, 1.15, 1.6, { p: [x, 0.85, 0.4] }, 0.1);
    b.sphere(PAL.coral, 0.15, { p: [x, 1.5, 1.1] }, 10);
  }
  for (const x of UNITS) {
    b.box(PAL.lilac, 0.7, 0.95, 0.7, { p: [x, 0.76, 0.4] }, 0.18);
    b.cyl(PAL.ink, 0.12, 0.14, 0.45, { p: [x, 1.45, 0.4] }, 12);
    b.box(PAL.mint, 0.22, 0.08, 0.3, { p: [x, 1.0, 0.8] }, 0.03); // status light
  }
  // Counter display on two posts.
  b.cyl(PAL.cream, 0.1, 0.1, 2.2, { p: [-1.2, 1.3, -1.5] }, 10);
  b.cyl(PAL.cream, 0.1, 0.1, 2.2, { p: [1.2, 1.3, -1.5] }, 10);
  b.box(PAL.lilac, 2.9, 1.25, 0.32, { p: [0, 2.55, -1.5] }, 0.14);
  for (let i = 0; i < 3; i++) {
    b.box(PAL.butter, 0.3, 0.5, 0.05, { p: [-0.55 + i * 0.55, 2.55, -1.3] }, 0.04);
  }
  for (const [i, c] of [PAL.mint, PAL.butter, PAL.coral].entries()) {
    b.sphere(c, 0.1, { p: [-0.5 + i * 0.5, 3.3, -1.5] }, 8);
  }
  group.add(b.mesh());

  // Screen background (changes colour; own material).
  const screenMat = new MeshStandardMaterial({
    color: 0x1f3b36,
    emissive: GREEN,
    emissiveIntensity: 0.25,
    roughness: 0.6,
  });
  const screen = new Mesh(
    new Builder().box(0xffffff, 2.5, 0.9, 0.06, { p: [0, 2.55, -1.32] }, 0.03).geometry(),
    screenMat
  );
  group.add(screen);

  // Rotors: three arms each.
  const rotors: Group[] = UNITS.map((x) => {
    const g = new Group();
    g.position.set(x, 1.55, 0.4);
    const r = new Builder().sphere(PAL.ink, 0.17, {}, 12);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      r.cyl(
        PAL.coral,
        0.06,
        0.06,
        0.95,
        {
          p: [Math.cos(a) * 0.45, -0.12, -Math.sin(a) * 0.45],
          r: [0, a, Math.PI / 2 - 0.25],
        },
        10
      ).sphere(PAL.butter, 0.1, { p: [Math.cos(a) * 0.9, -0.3, -Math.sin(a) * 0.9] }, 8);
    }
    g.add(r.mesh());
    group.add(g);
    return g;
  });

  const spin = new Spring(0, 0, 40, 9);
  const jig = { t: 0 };
  let blink = 0;

  return {
    group,
    play(name, ctx): boolean {
      if (name === N.pass) {
        spin.target += (Math.PI * 2) / 3;
        ctx.confetti();
        return true;
      }
      if (name === N.blocked) {
        jig.t = 1;
        blink = 1.2;
        ctx.flash(0xff4d4d);
        return true;
      }
      return false;
    },
    update(dt): void {
      spin.step(Math.min(dt, 0.03));
      let jiggle = 0;
      if (jig.t > 0) {
        jig.t = Math.max(0, jig.t - dt * 1.3);
        jiggle = Math.sin(jig.t * 50) * 0.18 * jig.t;
      }
      const first = rotors[0];
      const second = rotors[1];
      if (first) first.rotation.y = spin.x + jiggle;
      if (second) second.rotation.y = jiggle * 0.6;
      if (blink > 0) {
        blink = Math.max(0, blink - dt);
        const on = blink > 0 && Math.floor(blink * 6) % 2 === 0;
        screenMat.emissive.copy(on ? RED : GREEN);
        screenMat.emissiveIntensity = on ? 0.9 : 0.25;
        if (blink === 0) {
          screenMat.emissive.copy(GREEN);
          screenMat.emissiveIntensity = 0.25;
        }
      }
    },
  };
};
