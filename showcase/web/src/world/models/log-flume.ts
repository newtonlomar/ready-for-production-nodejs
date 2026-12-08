import {
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { Builder } from '../build.js';
import { PAL, instanceMat, vertexMat } from '../materials.js';
import { STATION_ANIMATIONS } from '../animations.js';
import { sweepCurve } from './common.js';
import type { ModelFactory } from './types.js';

const N = STATION_ANIMATIONS['log-flume'];
const CHUNKS = 22;
const GATE_U = 0.66;
const LENGTH = 30; // approx. metres of channel

/** Winding water channel on supports with a drop, flowing water chunks, a gate and a log boat. */
export const createLogFlume: ModelFactory = () => {
  const group = new Group();
  const curve = new CatmullRomCurve3(
    (
      [
        [-3.6, 0.7, 2.6],
        [-3.6, 0.7, -1],
        [-1.6, 2.0, -3.6],
        [1.4, 4.0, -5.6],
        [4.2, 4.3, -3.6],
        [5.2, 2.9, -0.6],
        [4.4, 0.9, 2.0],
        [1.8, 0.7, 3.4],
      ] as const
    ).map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'centripetal'
  );
  curve.arcLengthDivisions = 400;

  const b = new Builder();
  b.cyl(PAL.cream, 7.4, 7.6, 0.28, { p: [0, 0.14, -1.2] }, 48);
  const p = new Vector3();
  for (let i = 0; i <= 30; i++) {
    curve.getPointAt(i / 30, p);
    if (p.y > 1.3)
      b.cyl(PAL.lilac, 0.12, 0.16, p.y - 0.2, { p: [p.x, (p.y - 0.2) / 2 + 0.15, p.z] }, 8);
  }
  // A rocky hill the drop comes down.
  b.sphere(PAL.sage, 2.2, { p: [5.6, 0.2, -2.6], s: [1, 1.2, 1] }, 16);
  b.sphere(PAL.leaf, 1.3, { p: [6.2, 0.1, -0.6] }, 12);
  group.add(b.mesh());

  const channelMat = vertexMat.clone();
  channelMat.side = DoubleSide;
  const channel = new Mesh(
    sweepCurve(
      curve,
      120,
      [
        [-0.95, 0.6],
        [-0.95, -0.15],
        [0.95, -0.15],
        [0.95, 0.6],
        [0.7, 0.6],
        [0.7, 0.12],
        [-0.7, 0.12],
        [-0.7, 0.6],
      ],
      true,
      new Color(PAL.sky)
    ),
    channelMat
  );
  channel.castShadow = true;
  group.add(channel);

  const waterMat = new MeshStandardMaterial({
    color: 0x6fcdf5,
    roughness: 0.2,
    transparent: true,
    opacity: 0.72,
    side: DoubleSide,
    depthWrite: false,
  });
  group.add(
    new Mesh(
      sweepCurve(
        curve,
        120,
        [
          [-0.68, 0.34],
          [0.68, 0.34],
        ],
        false
      ),
      waterMat
    )
  );

  // Water chunks.
  const chunks = new InstancedMesh(new SphereGeometry(0.27, 10, 8), instanceMat, CHUNKS);
  chunks.frustumCulled = false;
  const white = new Color(0xe8f8ff);
  const cu: number[] = [];
  for (let i = 0; i < CHUNKS; i++) {
    cu.push(i / CHUNKS);
    chunks.setColorAt(i, white);
  }
  group.add(chunks);

  // Gate and log boat.
  const gate = new Group();
  curve.getPointAt(GATE_U, p);
  gate.position.copy(p);
  const tg = curve.getTangentAt(GATE_U, new Vector3());
  gate.rotation.y = Math.atan2(tg.x, tg.z);
  gate.add(
    new Builder()
      .box(PAL.coral, 1.9, 0.9, 0.18, { p: [0, 0.35, 0] }, 0.06)
      .box(PAL.white, 1.9, 0.14, 0.2, { p: [0, 0.55, 0] }, 0.05)
      .mesh()
  );
  group.add(gate);

  const boat = new Group();
  boat.add(
    new Builder()
      .cyl(PAL.trunk, 0.3, 0.3, 1.5, { p: [0, 0.2, 0], r: [Math.PI / 2, 0, 0] }, 14)
      .cyl(PAL.cream, 0.28, 0.28, 0.03, { p: [0, 0.2, 0.76], r: [Math.PI / 2, 0, 0] }, 14)
      .sphere(PAL.pink, 0.2, { p: [0, 0.55, 0.15] }, 10)
      .sphere(PAL.butter, 0.2, { p: [0, 0.55, -0.3] }, 10)
      .mesh()
  );
  group.add(boat);

  let speed = 0.35;
  let closed = false;
  let bu = 0.1;
  const gateY = { v: 0 };
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3(1, 0.8, 1);
  const look = new Vector3();
  const order: number[] = Array.from({ length: CHUNKS }, (_, i) => i);

  return {
    offset: 5,
    group,
    play(name, ctx): boolean {
      if (name === N.flow) {
        closed = false;
        speed = 1;
        return true;
      }
      if (name === N.backpressure) {
        closed = true;
        speed = 1;
        ctx.flash(0xffb347);
        return true;
      }
      if (name === N.resume) {
        closed = false;
        speed = 1;
        ctx.confetti();
        return true;
      }
      return false;
    },
    update(dt, time): void {
      const v = (speed * 3.2 * dt) / LENGTH;
      if (closed) {
        order.sort((a, b2) => (cu[b2] as number) - (cu[a] as number));
        let rank = 0;
        for (const i of order) {
          const cur = cu[i] as number;
          if (cur < GATE_U) {
            cu[i] = Math.min(cur + v, GATE_U - 0.02 - rank * 0.016);
            rank++;
          } else cu[i] = cur + v;
        }
      } else for (let i = 0; i < CHUNKS; i++) cu[i] = (cu[i] as number) + v;
      for (let i = 0; i < CHUNKS; i++) {
        let u = cu[i] as number;
        if (u >= 1) {
          u -= 1;
          cu[i] = u;
        }
        curve.getPointAt(u, p);
        p.y += 0.42 + Math.sin(time * 4 + i) * 0.04;
        p.x += Math.sin(i * 7.3) * 0.2 * Math.cos(u * 20);
        m.compose(p, q, s);
        chunks.setMatrixAt(i, m);
      }
      chunks.instanceMatrix.needsUpdate = true;
      const target = closed ? 0 : 1.5;
      gateY.v += (target - gateY.v) * Math.min(1, dt * 5);
      gate.children[0]?.position.set(0, gateY.v, 0);
      bu = (bu + v * 0.7) % 1;
      curve.getPointAt(bu, p);
      curve.getPointAt(Math.min(1, bu + 0.01), look);
      boat.position.set(p.x, p.y + 0.45 + Math.sin(time * 3) * 0.04, p.z);
      boat.lookAt(look.x, look.y + 0.45, look.z);
    },
  };
};
