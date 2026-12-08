import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  BoxGeometry,
  ShapeGeometry,
  Shape,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder } from './build.js';
import { PAL, blobShadowMat, instanceMat, mat, vertexMat } from './materials.js';
import { ROAD_HALF_WIDTH, ROAD_LENGTH, pointAt, rightAt, roadDistance, tangentAt } from './road.js';
import { mulberry32, smoothstep } from './util.js';

export interface Footprint {
  x: number;
  z: number;
  r: number;
}
/** A stretch of road (arc-length metres) that must stay free of scenery. */
export interface Reserved {
  s: number;
  r: number;
}

export interface Scenery {
  group: Group;
  update(time: number): void;
  /** Shows `fraction` (0..1) of the flowers and balloons (weak devices draw fewer). */
  setDensity(fraction: number): void;
}

const GROUND_SIZE = 760;
const GROUND_SEG = 150;
const HILL_AMP = 2.4;

function hill(x: number, z: number): number {
  const n =
    0.55 * Math.sin(x * 0.031 + 1.7) * Math.cos(z * 0.027 - 0.4) +
    0.3 * Math.sin((x * 0.7 + z) * 0.055 + 2.1) +
    0.15 * Math.sin(x * 0.11) * Math.sin(z * 0.09);
  return (n + 1) * 0.5 * HILL_AMP;
}
const heightFor = (x: number, z: number, d: number): number => hill(x, z) * smoothstep(14, 36, d);

function createGround(): Mesh {
  const g = new PlaneGeometry(GROUND_SIZE, GROUND_SIZE, GROUND_SEG, GROUND_SEG);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const a = new Color(PAL.grass);
  const b = new Color(PAL.grassDark);
  const c = new Color(PAL.sage);
  const tmp = new Color();
  const cx = 6;
  const cz = -30;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    const d = roadDistance(x, z);
    const h = heightFor(x, z, d);
    pos.setXYZ(i, x - cx, h, z - cz);
    const n = 0.5 + 0.5 * Math.sin(x * 0.05) * Math.cos(z * 0.043 + 1);
    tmp
      .copy(a)
      .lerp(b, n * 0.8)
      .lerp(c, smoothstep(0.2, 1, hill(x, z) / HILL_AMP) * 0.55);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const mesh = new Mesh(g, vertexMat);
  mesh.position.set(cx, 0, cz);
  mesh.receiveShadow = true;
  return mesh;
}

interface Placed {
  m: Matrix4;
  c?: Color;
}

const CELL = 40;

/**
 * Instanced batches are split into spatial cells so frustum culling (camera and shadow camera)
 * only draws what is near the car.
 */
function instanced(
  geo: BufferGeometry,
  material: Material,
  items: Placed[],
  cast: boolean,
  receive = true
): Group {
  const cells = new Map<string, Placed[]>();
  for (const it of items) {
    const key = `${Math.floor((it.m.elements[12] ?? 0) / CELL)}:${Math.floor((it.m.elements[14] ?? 0) / CELL)}`;
    const list = cells.get(key);
    if (list) list.push(it);
    else cells.set(key, [it]);
  }
  const out = new Group();
  for (const list of cells.values()) {
    const mesh = new InstancedMesh(geo, material, list.length);
    list.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      if (it.c) mesh.setColorAt(i, it.c);
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 4;
    out.add(mesh);
  }
  return out;
}

const Q = new Quaternion();
const V = new Vector3();
const S = new Vector3();
const UP = new Vector3(0, 1, 0);
function place(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  Q.setFromAxisAngle(UP, yaw);
  return new Matrix4().compose(V.set(x, y, z), Q, S.set(sx, sy, sz));
}

const TINTS = ['#ffffff', '#f4ffe9', '#eafaf0', '#fffbe6', '#f1f7ff'].map((c) => new Color(c));

export function createScenery(footprints: Footprint[], reserved: Reserved[]): Scenery {
  const group = new Group();
  group.add(createGround());

  const rnd = mulberry32(20261208);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)] as T;
  const placed: Footprint[] = [...footprints];
  const blobs: Placed[] = [];
  const p = new Vector3();
  const r = new Vector3();

  const free = (x: number, z: number, rad: number, gap = 0.4): boolean => {
    for (const f of placed) {
      const dx = f.x - x;
      const dz = f.z - z;
      const m = f.r + rad + gap;
      if (dx * dx + dz * dz < m * m) return false;
    }
    return true;
  };
  const nearReserved = (s: number, margin = 0): boolean =>
    reserved.some((q) => Math.abs(q.s - s) < q.r + margin);

  /** Picks a spot beside the road (lateral distance in [dmin, dmax]). */
  const spot = (dmin: number, dmax: number): { x: number; z: number; d: number } => {
    const t = rnd();
    pointAt(t, p);
    rightAt(t, r);
    const side = rnd() < 0.5 ? -1 : 1;
    const lat = dmin + (dmax - dmin) * Math.pow(rnd(), 1.3);
    const x = p.x + r.x * lat * side + (rnd() - 0.5) * 3;
    const z = p.z + r.z * lat * side + (rnd() - 0.5) * 3;
    return { x, z, d: roadDistance(x, z) };
  };

  const blob = (x: number, y: number, z: number, radius: number): void => {
    blobs.push({ m: place(x, y + 0.05, z, 0, radius * 2, 1, radius * 2) });
  };

  // ---- Trees (round, blossom, autumn, pine) ----
  const treeBuilders: Array<() => Builder> = [
    () => roundTree(PAL.leaf, PAL.leafDark),
    () => roundTree(PAL.pink, 0xf58fae),
    () => roundTree(PAL.butter, 0xf5c15e),
    () => pineTree(),
  ];
  function roundTree(a: number, b: number): Builder {
    return new Builder()
      .cyl(PAL.trunk, 0.2, 0.32, 1.8, { p: [0, 0.9, 0] }, 10)
      .sphere(a, 1.35, { p: [0, 2.7, 0] }, 16)
      .sphere(b, 0.95, { p: [0.85, 2.15, 0.3] }, 14)
      .sphere(a, 1.0, { p: [-0.8, 2.3, -0.35] }, 14)
      .sphere(b, 0.8, { p: [0.15, 3.55, 0.15] }, 12);
  }
  function pineTree(): Builder {
    return new Builder()
      .cyl(PAL.trunk, 0.2, 0.3, 1.2, { p: [0, 0.6, 0] }, 10)
      .cyl(PAL.mint, 0.25, 1.6, 1.7, { p: [0, 1.8, 0] }, 14)
      .cyl(0x74cfa4, 0.2, 1.25, 1.5, { p: [0, 2.9, 0] }, 14)
      .sphere(0x62bd9a, 0.55, { p: [0, 3.9, 0] }, 12);
  }
  const treeItems: Placed[][] = treeBuilders.map(() => []);
  for (let n = 0, attempts = 0; n < 360 && attempts < 6000; attempts++) {
    const s = spot(11, 34);
    if (s.d < 10.5) continue;
    const scale = 0.8 + rnd() * 0.7;
    if (!free(s.x, s.z, 1.5 * scale)) continue;
    placed.push({ x: s.x, z: s.z, r: 1.5 * scale });
    const h = heightFor(s.x, s.z, s.d);
    const v = rnd() < 0.55 ? 0 : 1 + Math.floor(rnd() * 3);
    treeItems[v]?.push({ m: place(s.x, h, s.z, rnd() * 6.28, scale), c: pick(TINTS) });
    blob(s.x, h, s.z, 1.9 * scale);
    n++;
  }
  treeBuilders.forEach((make, i) => {
    const items = treeItems[i] ?? [];
    if (items.length) group.add(instanced(make().geometry(), vertexMat, items, true));
  });

  // ---- Bushes ----
  const bushGeo = new Builder()
    .sphere(PAL.leaf, 0.75, { p: [0, 0.55, 0], s: [1, 0.8, 1] }, 14)
    .sphere(PAL.leafDark, 0.55, { p: [0.65, 0.4, 0.2] }, 10)
    .sphere(PAL.leaf, 0.5, { p: [-0.55, 0.4, -0.25] }, 10)
    .geometry();
  const bushItems: Placed[] = [];
  for (let n = 0, attempts = 0; n < 380 && attempts < 4000; attempts++) {
    const s = spot(6.6, 22);
    if (s.d < 6.4) continue;
    const scale = 0.6 + rnd() * 0.8;
    if (!free(s.x, s.z, 0.8 * scale, 0.1)) continue;
    placed.push({ x: s.x, z: s.z, r: 0.8 * scale });
    const h = heightFor(s.x, s.z, s.d);
    bushItems.push({ m: place(s.x, h, s.z, rnd() * 6.28, scale), c: pick(TINTS) });
    blob(s.x, h, s.z, 1.15 * scale);
    n++;
  }
  group.add(instanced(bushGeo, vertexMat, bushItems, true));

  // ---- Flowers (3 colour variants, in patches) ----
  const flowerGeo = (petal: number): BufferGeometry => {
    const b = new Builder().cyl(PAL.leafDark, 0.025, 0.03, 0.45, { p: [0, 0.22, 0] }, 5);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.sphere(petal, 0.09, { p: [Math.cos(a) * 0.11, 0.5, Math.sin(a) * 0.11] }, 6);
    }
    return b.sphere(PAL.butter, 0.08, { p: [0, 0.52, 0] }, 6).geometry();
  };
  const flowerItems: Placed[][] = [[], [], []];
  for (let patch = 0; patch < 170; patch++) {
    const s = spot(6.8, 18);
    if (s.d < 6.6) continue;
    const v = Math.floor(rnd() * 3);
    const n = 6 + Math.floor(rnd() * 7);
    for (let i = 0; i < n; i++) {
      const x = s.x + (rnd() - 0.5) * 3;
      const z = s.z + (rnd() - 0.5) * 3;
      const d = roadDistance(x, z);
      if (d < 6.6 || !free(x, z, 0.15, 0)) continue;
      flowerItems[v]?.push({ m: place(x, heightFor(x, z, d), z, rnd() * 6.28, 0.8 + rnd() * 0.6) });
    }
  }
  const flowerMeshes: Array<{ mesh: InstancedMesh; full: number }> = [];
  [PAL.coral, PAL.white, PAL.lilac].forEach((c, i) => {
    const items = flowerItems[i] ?? [];
    if (!items.length) return;
    const g = instanced(flowerGeo(c), vertexMat, items, false, false);
    g.traverse((o) => {
      if (o instanceof InstancedMesh) flowerMeshes.push({ mesh: o, full: o.count });
    });
    group.add(g);
  });

  // ---- Rocks ----
  const rockItems: Placed[] = [];
  const rockColors = [PAL.lilac, PAL.peach, 0xd9cdea, 0xf2d9c8].map((c) => new Color(c));
  for (let n = 0, attempts = 0; n < 40 && attempts < 600; attempts++) {
    const s = spot(8, 40);
    const sc = 0.5 + rnd() * 0.9;
    if (s.d < 7.5 || !free(s.x, s.z, sc, 0.2)) continue;
    placed.push({ x: s.x, z: s.z, r: sc });
    const h = heightFor(s.x, s.z, s.d);
    rockItems.push({
      m: place(s.x, h + sc * 0.2, s.z, rnd() * 6, sc, sc * 0.65, sc * 0.9),
      c: pick(rockColors),
    });
    blob(s.x, h, s.z, sc * 1.3);
    n++;
  }
  group.add(instanced(new SphereGeometry(0.8, 12, 8), instanceMat, rockItems, true));

  // ---- Along the road: fence, lamps, bunting ----
  const chunkHash = (c: number, side: number): number => {
    const x = Math.sin(c * 12.9898 + side * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const postGeo = new Builder()
    .box(PAL.white, 0.2, 0.95, 0.2, { p: [0, 0.47, 0] }, 0.06)
    .sphere(PAL.coral, 0.15, { p: [0, 1.0, 0] }, 10)
    .geometry();
  const postItems: Placed[] = [];
  const railItems: Placed[] = [];
  const fenceLat = ROAD_HALF_WIDTH + 2.1;
  const fenceStep = 3;
  for (const side of [-1, 1]) {
    for (let s = 6; s < ROAD_LENGTH - 6; s += fenceStep) {
      if (nearReserved(s, 2) || nearReserved(s + fenceStep, 2)) continue;
      if (chunkHash(Math.floor(s / 21), side) > 0.62) continue;
      const t0 = s / ROAD_LENGTH;
      const t1 = (s + fenceStep) / ROAD_LENGTH;
      pointAt(t0, p);
      rightAt(t0, r);
      const ax = p.x + r.x * fenceLat * side;
      const az = p.z + r.z * fenceLat * side;
      pointAt(t1, p);
      rightAt(t1, r);
      const bx = p.x + r.x * fenceLat * side;
      const bz = p.z + r.z * fenceLat * side;
      postItems.push({ m: place(ax, 0, az, 0, 1) });
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(-(bz - az), bx - ax);
      for (const y of [0.35, 0.68]) {
        railItems.push({ m: place((ax + bx) / 2, y, (az + bz) / 2, yaw, len, 1, 1) });
      }
      if (s + fenceStep >= ROAD_LENGTH - 6 || nearReserved(s + fenceStep * 2, 2)) {
        postItems.push({ m: place(bx, 0, bz, 0, 1) });
      }
    }
  }
  group.add(instanced(postGeo, vertexMat, postItems, true));
  group.add(instanced(new BoxGeometry(1, 0.1, 0.07), mat(PAL.cream), railItems, true, true));

  const lampGeo = new Builder()
    .cyl(PAL.coralDark, 0.22, 0.28, 0.35, { p: [0, 0.17, 0] }, 12)
    .cyl(PAL.white, 0.07, 0.1, 3.3, { p: [0, 1.9, 0] }, 10)
    .sphere(PAL.butter, 0.34, { p: [0, 3.75, 0] }, 14)
    .cyl(PAL.coral, 0.05, 0.42, 0.3, { p: [0, 4.12, 0] }, 12)
    .geometry();
  const lampItems: Placed[] = [];
  const lampLat = ROAD_HALF_WIDTH + 1.6;
  const lampStep = 30;
  const lampSlots: Array<{ s: number; side: number }> = [];
  for (const side of [-1, 1]) {
    for (let s = 14 + (side > 0 ? 0 : lampStep / 2); s < ROAD_LENGTH - 10; s += lampStep) {
      if (nearReserved(s, 6)) continue;
      pointAt(s / ROAD_LENGTH, p);
      rightAt(s / ROAD_LENGTH, r);
      const x = p.x + r.x * lampLat * side;
      const z = p.z + r.z * lampLat * side;
      lampItems.push({ m: place(x, 0, z, 0, 1) });
      blob(x, 0, z, 0.9);
      lampSlots.push({ s, side });
    }
  }
  group.add(instanced(lampGeo, vertexMat, lampItems, true));

  // Bunting between consecutive lamps of the same side.
  const flagGeo = (() => {
    const sh = new Shape();
    sh.moveTo(-0.26, 0);
    sh.lineTo(0.26, 0);
    sh.lineTo(0, -0.55);
    sh.closePath();
    return new ShapeGeometry(sh);
  })();
  const flagMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: DoubleSide });
  const flagColors = [PAL.coral, PAL.butter, PAL.sky, PAL.lilac, PAL.mint, PAL.pink].map(
    (c) => new Color(c)
  );
  const flagItems: Placed[] = [];
  const ropes: BufferGeometry[] = [];
  const tg = new Vector3();
  for (const side of [-1, 1]) {
    const slots = lampSlots.filter((l) => l.side === side);
    for (let i = 0; i < slots.length - 1; i++) {
      const a = slots[i];
      const b = slots[i + 1];
      if (!a || !b || b.s - a.s > lampStep * 2.1 || b.s - a.s < lampStep * 0.9) continue;
      if (reserved.some((q) => q.s > a.s - 2 && q.s < b.s + 2)) continue;
      const pts: Vector3[] = [];
      const steps = 12;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const t = (a.s + (b.s - a.s) * u) / ROAD_LENGTH;
        pointAt(t, p);
        rightAt(t, r);
        const sag = 4 * u * (1 - u) * 0.9;
        pts.push(new Vector3(p.x + r.x * lampLat * side, 3.95 - sag, p.z + r.z * lampLat * side));
        if (k > 0 && k < steps && k % 1 === 0) {
          tangentAt(t, tg);
          flagItems.push({
            m: place(
              pts[k]?.x ?? 0,
              (pts[k]?.y ?? 0) - 0.02,
              pts[k]?.z ?? 0,
              Math.atan2(-tg.z, tg.x),
              1
            ),
            c: flagColors[(k + i) % flagColors.length] as Color,
          });
        }
      }
      ropes.push(new TubeGeometry(new CatmullRomCurve3(pts), 24, 0.025, 4));
    }
  }
  if (ropes.length) {
    const rope = new Mesh(mergeGeometries(ropes, false), mat(PAL.cream));
    rope.castShadow = false;
    group.add(rope);
  }
  group.add(instanced(flagGeo, flagMat, flagItems, false, false));

  // ---- Balloons (bobbing) and their strings ----
  const balloonColors = [
    PAL.coral,
    PAL.butter,
    PAL.sky,
    PAL.lilac,
    PAL.mint,
    PAL.pink,
    PAL.peach,
  ].map((c) => new Color(c));
  const balloonBase: Array<{ x: number; y: number; z: number; ph: number }> = [];
  const stringItems: Placed[] = [];
  for (let cl = 0; cl < 16; cl++) {
    const s = spot(7.5, 13);
    if (s.d < 7.3 || !free(s.x, s.z, 0.6, 0)) continue;
    const h = heightFor(s.x, s.z, s.d);
    const n = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const bx = s.x + (rnd() - 0.5) * 1.2;
      const bz = s.z + (rnd() - 0.5) * 1.2;
      const hh = 2.6 + rnd() * 1.4;
      balloonBase.push({ x: bx, y: h + hh + 0.5, z: bz, ph: rnd() * 6.28 });
      stringItems.push({ m: place(bx, h + hh / 2, bz, 0, 1, hh, 1) });
    }
    blob(s.x, h, s.z, 0.8);
  }
  const balloonMesh = new InstancedMesh(
    new SphereGeometry(0.5, 16, 12),
    instanceMat,
    Math.max(1, balloonBase.length)
  );
  balloonMesh.count = balloonBase.length;
  balloonMesh.castShadow = true;
  balloonMesh.frustumCulled = false;
  balloonBase.forEach((b, i) => balloonMesh.setColorAt(i, pick(balloonColors)));
  group.add(balloonMesh);
  const stringMesh = new InstancedMesh(
    new CylinderGeometry(0.012, 0.012, 1, 4),
    mat(PAL.white),
    Math.max(1, stringItems.length)
  );
  stringItems.forEach((it, i) => stringMesh.setMatrixAt(i, it.m));
  stringMesh.count = stringItems.length;
  stringMesh.frustumCulled = false;
  group.add(stringMesh);

  // ---- Hedge walls closing both road ends ----
  const ends = new Builder();
  for (const [t, dir] of [
    [0, -1],
    [1, 1],
  ] as const) {
    pointAt(t, p);
    tangentAt(t, tg);
    rightAt(t, r);
    for (let i = -5; i <= 5; i++) {
      const rad = 1.0 + ((i * 7) % 3) * 0.12;
      ends.sphere(
        i % 2 ? PAL.leaf : PAL.leafDark,
        rad,
        {
          p: [
            p.x + r.x * i * 1.0 + tg.x * dir * 1.6,
            rad * 0.8,
            p.z + r.z * i * 1.0 + tg.z * dir * 1.6,
          ],
          s: [1, 0.85, 1],
        },
        12
      );
    }
  }
  group.add(ends.mesh());

  group.add(
    instanced(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobShadowMat, blobs, false, false)
  );

  // Balloon bobbing
  const bm = new Matrix4();
  const bq = new Quaternion();
  const bs = new Vector3(1, 1.18, 1);
  const bp = new Vector3();
  let shownBalloons = balloonBase.length;
  return {
    group,
    setDensity(fraction: number): void {
      const f = Math.min(1, Math.max(0, fraction));
      for (const { mesh, full } of flowerMeshes) mesh.count = Math.ceil(full * f);
      shownBalloons = Math.ceil(balloonBase.length * f);
      balloonMesh.count = shownBalloons;
      stringMesh.count = Math.min(shownBalloons, stringItems.length);
    },
    update(time: number): void {
      for (let i = 0; i < shownBalloons; i++) {
        const b = balloonBase[i];
        if (!b) continue;
        bp.set(
          b.x + Math.sin(time * 0.8 + b.ph) * 0.12,
          b.y + Math.sin(time * 1.3 + b.ph) * 0.18,
          b.z
        );
        bm.compose(bp, bq, bs);
        balloonMesh.setMatrixAt(i, bm);
      }
      balloonMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
