import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  Shape,
  Vector3,
} from 'three';
import type { StationDefinition, StationId, ZoneId } from '../contracts.js';
import { Builder } from './build.js';
import { Confetti } from './effects.js';
import { MODELS } from './models/index.js';
import type { Model, ModelCtx } from './models/types.js';
import { PAL, blobShadowMat, blobTexture } from './materials.js';
import { ROAD_HALF_WIDTH, ROAD_LENGTH, pointAt, rightAt, tangentAt } from './road.js';
import { damp, prefersReducedMotion } from './util.js';

export interface ZoneDef {
  id: ZoneId;
  /** Road position of the boom gate that closes the END of the zone. */
  barrierT: number;
  accent: number;
}

export const ZONES: readonly ZoneDef[] = [
  { id: 'entrance', barrierT: 0.135, accent: PAL.coral },
  { id: 'foundations', barrierT: 0.245, accent: PAL.sky },
  { id: 'speed', barrierT: 0.36, accent: PAL.butter },
  { id: 'identity', barrierT: 0.44, accent: PAL.lilac },
  { id: 'async', barrierT: 0.595, accent: PAL.mint },
  { id: 'quality', barrierT: 0.71, accent: PAL.peach },
  { id: 'operations', barrierT: 0.86, accent: 0x7fd0d6 },
];

/** All 16 stations in DESIGN.md order, spread along the road, sides alternating. */
export const STATIONS: StationDefinition[] = [
  { id: 'main-gate', zone: 'entrance', roadT: 0.035, side: 'left' },
  { id: 'ticket-booth', zone: 'entrance', roadT: 0.075, side: 'right' },
  { id: 'park-map', zone: 'entrance', roadT: 0.105, side: 'left' },
  { id: 'lockers', zone: 'foundations', roadT: 0.17, side: 'right' },
  { id: 'locker-keys', zone: 'foundations', roadT: 0.205, side: 'left' },
  { id: 'popcorn', zone: 'speed', roadT: 0.285, side: 'right' },
  { id: 'turnstile', zone: 'speed', roadT: 0.32, side: 'left' },
  { id: 'wristband', zone: 'identity', roadT: 0.4, side: 'right' },
  { id: 'roller-coaster', zone: 'async', roadT: 0.48, side: 'left' },
  { id: 'ferris-wheel', zone: 'async', roadT: 0.52, side: 'right' },
  { id: 'log-flume', zone: 'async', roadT: 0.555, side: 'left' },
  { id: 'safety-inspection', zone: 'quality', roadT: 0.635, side: 'right' },
  { id: 'high-striker', zone: 'quality', roadT: 0.67, side: 'left' },
  { id: 'container-dock', zone: 'operations', roadT: 0.75, side: 'right' },
  { id: 'control-tower', zone: 'operations', roadT: 0.785, side: 'left' },
  { id: 'hall-of-fame', zone: 'operations', roadT: 0.82, side: 'right' },
];

const BOOTH_LATERAL = 8.9;
const BEACON_LATERAL = 1.9;
/** Interaction radius, metres. */
export const INTERACTION_RADIUS = 7;

export interface StationRuntime {
  def: StationDefinition;
  /** World-space point (the beacon centre) distance is measured from. */
  anchor: Vector3;
}

export interface Stations {
  group: Group;
  runtime: StationRuntime[];
  /** Arc length (m) up to which the car may drive, given the closed barriers. */
  limitS(): number;
  setZoneOpen(zone: ZoneId, open: boolean): void;
  play(id: StationId, name: string): void;
  /** Caps the confetti particles per burst (weak devices). */
  setConfettiMax(n: number): void;
  update(dt: number, time: number, near: StationId | null): void;
}

const zoneOf = (id: ZoneId): ZoneDef => ZONES.find((z) => z.id === id) ?? (ZONES[0] as ZoneDef);

// ---------------------------------------------------------------------------------------------
// Model builders. Booth frame: origin on the ground, front = +Z. Icons: front = +Z, base at y=0.
// ---------------------------------------------------------------------------------------------

function starGeometry(outer: number, inner: number, depth: number): ExtrudeGeometry {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

const W = PAL.white;

const ICONS: Record<StationId, (b: Builder) => void> = {
  'main-gate': () => undefined,
  'ticket-booth': () => undefined,
  'park-map': () => undefined,
  lockers: (b) => {
    const cols = [PAL.sky, PAL.coral, PAL.butter];
    cols.forEach((c, i) => {
      b.box(c, 0.5, 1.1, 0.5, { p: [(i - 1) * 0.56, 0.55, 0] }, 0.1);
      b.sphere(W, 0.06, { p: [(i - 1) * 0.56 + 0.12, 0.6, 0.26] }, 8);
      b.box(PAL.ink, 0.3, 0.04, 0.02, { p: [(i - 1) * 0.56, 0.9, 0.25] }, 0.01);
    });
  },
  'locker-keys': (b) => {
    b.torus(PAL.butter, 0.3, 0.11, { p: [0, 1.2, 0] });
    b.cyl(PAL.butter, 0.1, 0.1, 0.95, { p: [0, 0.45, 0] }, 12);
    b.box(PAL.butter, 0.3, 0.16, 0.16, { p: [0.17, 0.15, 0] }, 0.05);
    b.box(PAL.butter, 0.24, 0.16, 0.16, { p: [0.14, 0.42, 0] }, 0.05);
  },
  popcorn: (b) => {
    b.cyl(PAL.coral, 0.55, 0.38, 0.85, { p: [0, 0.43, 0] });
    b.cyl(W, 0.545, 0.46, 0.22, { p: [0, 0.43, 0] });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.sphere(
        i % 2 ? W : PAL.butter,
        0.24,
        {
          p: [Math.cos(a) * 0.3, 1.0 + (i % 3) * 0.08, Math.sin(a) * 0.3],
        },
        10
      );
    }
    b.sphere(W, 0.26, { p: [0, 1.22, 0] }, 10);
  },
  turnstile: (b) => {
    b.cyl(PAL.ink, 0.14, 0.18, 1.1, { p: [0, 0.55, 0] }, 12);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      b.cyl(
        PAL.lilac,
        0.07,
        0.07,
        0.9,
        {
          p: [Math.cos(a) * 0.45, 0.95, -Math.sin(a) * 0.45],
          r: [0, a, Math.PI / 2],
        },
        10
      );
      b.sphere(PAL.coral, 0.1, { p: [Math.cos(a) * 0.9, 0.95, -Math.sin(a) * 0.9] }, 8);
    }
  },
  wristband: (b) => {
    b.torus(PAL.pink, 0.5, 0.17, { p: [0, 0.75, 0] });
    b.torus(PAL.butter, 0.5, 0.05, { p: [0, 0.75, 0.15] });
    b.box(PAL.butter, 0.34, 0.2, 0.16, { p: [0, 1.25, 0] }, 0.06);
  },
  'roller-coaster': (b) => {
    b.torus(PAL.coral, 0.72, 0.1, { p: [0, 0.35, 0] }, Math.PI);
    b.torus(PAL.butter, 0.4, 0.09, { p: [0.72 + 0.4, 0.35, 0] }, Math.PI);
    b.box(PAL.cream, 0.12, 0.4, 0.12, { p: [-0.72, 0.2, 0] }, 0.04);
    b.box(PAL.cream, 0.12, 0.4, 0.12, { p: [0.72, 0.2, 0] }, 0.04);
    b.box(PAL.cream, 0.12, 0.4, 0.12, { p: [1.52, 0.2, 0] }, 0.04);
    b.box(PAL.sky, 0.36, 0.2, 0.26, { p: [-0.3, 0.97, 0], r: [0, 0, 0.7] }, 0.08);
  },
  'ferris-wheel': (b) => {
    b.torus(PAL.sky, 0.72, 0.06, { p: [0, 1.05, 0] });
    for (let i = 0; i < 4; i++) {
      b.box(W, 0.05, 1.44, 0.05, { p: [0, 1.05, 0], r: [0, 0, (i / 4) * Math.PI] }, 0.02);
    }
    const cols = [PAL.coral, PAL.butter, PAL.mint, PAL.lilac, PAL.pink, PAL.peach];
    cols.forEach((c, i) => {
      const a = (i / cols.length) * Math.PI * 2;
      b.sphere(c, 0.14, { p: [Math.cos(a) * 0.72, 1.05 + Math.sin(a) * 0.72, 0] }, 8);
    });
    b.box(PAL.coral, 0.1, 1.15, 0.1, { p: [-0.25, 0.45, 0], r: [0, 0, 0.28] }, 0.04);
    b.box(PAL.coral, 0.1, 1.15, 0.1, { p: [0.25, 0.45, 0], r: [0, 0, -0.28] }, 0.04);
  },
  'log-flume': (b) => {
    b.box(PAL.sky, 1.7, 0.4, 0.8, { p: [0, 0.2, 0] }, 0.18);
    [-0.55, 0, 0.55].forEach((x) =>
      b.sphere(0xb7e0f5, 0.3, { p: [x, 0.42, 0.1], s: [1, 0.7, 1] }, 10)
    );
    b.cyl(PAL.trunk, 0.24, 0.24, 1.0, { p: [0, 0.75, 0], r: [0, 0, Math.PI / 2 - 0.15] }, 14);
    b.cyl(PAL.cream, 0.2, 0.2, 0.02, { p: [0.5, 0.82, 0], r: [0, 0, Math.PI / 2 - 0.15] }, 14);
  },
  'safety-inspection': (b) => {
    b.box(W, 1.2, 1.5, 0.14, { p: [0, 0.85, -0.12] }, 0.07);
    b.box(PAL.coral, 0.5, 0.18, 0.2, { p: [0, 1.62, -0.1] }, 0.06);
    b.box(PAL.mint, 0.26, 0.55, 0.16, { p: [-0.25, 0.6, 0.02], r: [0, 0, 0.78] }, 0.07);
    b.box(PAL.mint, 0.26, 1.0, 0.16, { p: [0.12, 0.82, 0.02], r: [0, 0, -0.72] }, 0.07);
  },
  'high-striker': (b) => {
    b.box(PAL.coral, 0.9, 0.3, 0.6, { p: [0, 0.15, 0] }, 0.1);
    b.box(PAL.butter, 0.28, 1.9, 0.2, { p: [0, 1.2, 0] }, 0.08);
    for (let i = 0; i < 5; i++)
      b.box(i % 2 ? W : PAL.sky, 0.3, 0.12, 0.22, { p: [0, 0.5 + i * 0.35, 0.02] }, 0.03);
    b.sphere(PAL.pink, 0.26, { p: [0, 2.2, 0] }, 12);
    b.cyl(PAL.trunk, 0.05, 0.05, 0.9, { p: [0.7, 0.55, 0.2], r: [0, 0, -0.5] }, 8);
    b.box(PAL.lilac, 0.5, 0.3, 0.3, { p: [0.95, 0.12, 0.2], r: [0, 0, -0.5] }, 0.08);
  },
  'container-dock': (b) => {
    b.box(PAL.coral, 1.6, 0.8, 0.8, { p: [-0.1, 0.4, 0] }, 0.08);
    for (let i = 0; i < 6; i++)
      b.box(PAL.cream, 0.06, 0.7, 0.04, { p: [-0.7 + i * 0.25, 0.4, 0.4] }, 0.02);
    b.box(PAL.sky, 1.3, 0.7, 0.75, { p: [0.15, 1.15, 0] }, 0.08);
    for (let i = 0; i < 5; i++)
      b.box(PAL.cream, 0.06, 0.6, 0.04, { p: [-0.3 + i * 0.22, 1.15, 0.38] }, 0.02);
    b.box(PAL.ink, 0.1, 0.1, 0.1, { p: [0.9, 0.82, 0.3] }, 0.03);
  },
  'control-tower': (b) => {
    b.cyl(PAL.mint, 0.3, 0.42, 1.5, { p: [0, 0.75, 0] }, 16);
    b.cyl(PAL.sky2, 0.62, 0.62, 0.4, { p: [0, 1.7, 0] }, 20);
    b.cyl(PAL.window, 0.64, 0.64, 0.2, { p: [0, 1.72, 0] }, 20);
    b.cyl(PAL.coral, 0.05, 0.75, 0.4, { p: [0, 2.1, 0] }, 20);
    b.cyl(W, 0.03, 0.03, 0.5, { p: [0, 2.5, 0] }, 6);
    b.sphere(PAL.coral, 0.09, { p: [0, 2.8, 0] }, 8);
  },
  'hall-of-fame': (b) => {
    b.box(PAL.lilac, 0.9, 0.22, 0.6, { p: [0, 0.11, 0] }, 0.08);
    b.cyl(PAL.butter, 0.1, 0.18, 0.5, { p: [0, 0.45, 0] }, 14);
    b.cyl(PAL.butter, 0.55, 0.2, 0.7, { p: [0, 1.05, 0] }, 20);
    b.torus(PAL.butter, 0.22, 0.05, { p: [-0.58, 1.1, 0] });
    b.torus(PAL.butter, 0.22, 0.05, { p: [0.58, 1.1, 0] });
    b.add(starGeometry(0.28, 0.13, 0.12), PAL.coral, { p: [0, 1.62, 0] });
  },
};

/** Shared 3/4 turn: booths face the road AND the camera. */
const phiFor = (side: 1 | -1): number => (-side * Math.PI) / 4;

function awning(b: Builder, a: number, c: number, z: number, y: number, width: number): void {
  const n = 7;
  const w = width / n;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * w;
    const col = i % 2 ? c : a;
    b.box(col, w, 0.1, 1.3, { p: [x, y, z], r: [0.35, 0, 0] }, 0.04);
    b.sphere(col, w * 0.55, { p: [x, y - 0.22, z + 0.61] }, 8);
  }
}

function kiosk(b: Builder, accent: number): void {
  const dark = new Color(accent).multiplyScalar(0.85).getHex();
  b.cyl(PAL.cream, 2.9, 3.0, 0.28, { p: [0, 0.14, 0] }, 40);
  b.box(accent, 3.2, 2.4, 2.8, { p: [0, 1.5, -0.1] }, 0.4);
  b.box(PAL.cream, 2.3, 1.35, 0.16, { p: [0, 1.75, 1.3] }, 0.1);
  b.box(PAL.window, 1.95, 1.0, 0.2, { p: [0, 1.75, 1.34] }, 0.1);
  b.box(W, 2.6, 0.14, 0.7, { p: [0, 1.15, 1.6] }, 0.05);
  awning(b, PAL.white, accent === PAL.coral ? PAL.coralDark : dark, 2.06, 2.45, 3.0);
  // Striped circus roof made of wedges.
  const wedges = 10;
  for (let i = 0; i < wedges; i++) {
    const g = new CylinderGeometry(
      0.7,
      2.55,
      1.0,
      4,
      1,
      false,
      (i / wedges) * Math.PI * 2,
      (Math.PI * 2) / wedges
    );
    b.add(g, i % 2 ? PAL.white : dark, { p: [0, 3.2, -0.1] });
  }
  b.cyl(dark, 2.62, 2.62, 0.16, { p: [0, 2.72, -0.1] }, 40);
}

function boothFor(id: StationId, accent: number, phi: number): Builder {
  const b = new Builder();
  if (id === 'park-map') {
    mapKiosk(b, accent, phi);
    return b;
  }
  kiosk(b, accent);
  if (id === 'ticket-booth') {
    // Ticket roll, tickets and a giant ticket on the roof.
    b.cyl(PAL.cream, 0.22, 0.22, 0.6, { p: [-0.7, 1.4, 1.62], r: [0, 0, Math.PI / 2] }, 16);
    b.cyl(PAL.coral, 0.23, 0.23, 0.08, { p: [-0.98, 1.4, 1.62], r: [0, 0, Math.PI / 2] }, 16);
    b.box(W, 0.5, 0.02, 0.55, { p: [-0.5, 1.2, 1.95], r: [0.2, 0, 0] }, 0.01);
    b.box(PAL.butter, 0.4, 0.05, 0.22, { p: [0.55, 1.26, 1.65], r: [0, 0.3, 0] }, 0.02);
    b.box(PAL.sky, 0.4, 0.05, 0.22, { p: [0.62, 1.31, 1.6], r: [0, -0.2, 0] }, 0.02);
    b.push([0, 3.8, -0.1], 1.5, -phi);
    b.box(PAL.butter, 1.7, 0.9, 0.22, { p: [0, 0.55, 0], r: [0, 0, 0.08] }, 0.1);
    b.cyl(PAL.coral, 0.2, 0.2, 0.26, { p: [-0.85, 0.55, 0], r: [Math.PI / 2, 0, 0] }, 14);
    b.cyl(PAL.coral, 0.2, 0.2, 0.26, { p: [0.85, 0.5, 0], r: [Math.PI / 2, 0, 0] }, 14);
    for (let i = 0; i < 4; i++)
      b.box(PAL.coral, 0.06, 0.12, 0.25, { p: [-0.3, 0.9 - i * 0.16, 0] }, 0.02);
    b.add(starGeometry(0.28, 0.13, 0.12), PAL.coral, { p: [0.3, 0.55, 0] });
    b.pop();
  } else {
    b.push([0, 3.8, -0.1], 1.75, -phi);
    ICONS[id](b);
    b.pop();
  }
  return b;
}

function mapKiosk(b: Builder, accent: number, phi: number): void {
  b.push([0, 0, 0], 1, -phi);
  b.cyl(PAL.cream, 2.9, 3.0, 0.28, { p: [0, 0.14, 0] }, 40);
  b.cyl(PAL.coral, 0.13, 0.13, 3.0, { p: [-1.4, 1.7, 0] }, 12);
  b.cyl(PAL.coral, 0.13, 0.13, 3.0, { p: [1.4, 1.7, 0] }, 12);
  b.box(PAL.white, 3.5, 2.5, 0.3, { p: [0, 2.9, 0] }, 0.14);
  b.box(0xf3e7c9, 3.15, 2.15, 0.1, { p: [0, 2.9, 0.16] }, 0.05);
  // Land patches, lake, winding path, trees, "you are here" pin.
  b.box(PAL.leaf, 1.5, 1.0, 0.06, { p: [-0.9, 3.25, 0.24], r: [0, 0, 0.1] }, 0.03);
  b.box(PAL.sage, 1.2, 0.8, 0.06, { p: [1.05, 2.45, 0.24], r: [0, 0, -0.15] }, 0.03);
  b.cyl(
    PAL.sky,
    0.55,
    0.55,
    0.07,
    { p: [1.0, 3.35, 0.25], r: [Math.PI / 2, 0, 0], s: [1.4, 1, 0.8] },
    24
  );
  const path: Array<[number, number]> = [
    [-1.5, 2.1],
    [-1.0, 2.45],
    [-0.5, 2.7],
    [0, 2.8],
    [0.4, 2.95],
    [0.5, 3.35],
  ];
  path.forEach(([x, y]) => b.sphere(PAL.coral, 0.12, { p: [x, y, 0.3] }, 8));
  [
    [-1.3, 3.5],
    [-0.7, 3.0],
    [-0.55, 3.6],
    [1.45, 2.2],
    [0.8, 2.1],
  ].forEach(([x, y]) => b.sphere(PAL.leafDark, 0.17, { p: [x ?? 0, y ?? 0, 0.3] }, 8));
  b.cyl(PAL.coral, 0.01, 0.14, 0.3, { p: [0.5, 3.18, 0.34], r: [Math.PI / 2, 0, 0] }, 10);
  b.sphere(PAL.coral, 0.16, { p: [0.5, 3.18, 0.5] }, 10);
  b.box(accent, 3.8, 0.22, 0.6, { p: [0, 4.38, 0.05], r: [0.25, 0, 0] }, 0.08);
  b.pop();
}

function mainGate(): Builder {
  const b = new Builder();
  for (const side of [-1, 1]) {
    const x = side * 6.3;
    b.box(PAL.cream, 3.0, 0.5, 3.0, { p: [x, 0.25, 0] }, 0.15);
    b.box(PAL.coral, 2.2, 5.2, 2.2, { p: [x, 2.9, 0] }, 0.6);
    b.box(PAL.cream, 2.6, 0.4, 2.6, { p: [x, 4.7, 0] }, 0.18);
    b.box(PAL.cream, 2.5, 0.35, 2.5, { p: [x, 0.9, 0] }, 0.16);
    for (const z of [-1.1, 1.1]) {
      b.box(PAL.window, 0.75, 1.1, 0.2, { p: [x, 2.7, z] }, 0.1);
      b.box(PAL.cream, 1.0, 0.18, 0.28, { p: [x, 2.05, z * 1.05] }, 0.06);
    }
    b.cyl(PAL.lilac, 0.2, 1.8, 2.0, { p: [x, 6.0, 0] }, 32);
    b.cyl(PAL.cream, 1.0, 1.0, 0.28, { p: [x, 5.1, 0] }, 24);
    b.sphere(PAL.butter, 0.34, { p: [x, 7.2, 0] }, 14);
    b.cyl(W, 0.05, 0.05, 1.3, { p: [x, 7.8, 0] }, 6);
    b.box(side > 0 ? PAL.sky : PAL.butter, 1.0, 0.5, 0.06, { p: [x + 0.55, 8.2, 0] }, 0.02);
  }
  // Chunky arch made of beads along an ellipse.
  const ax = 6.3;
  const ay = 1.7;
  const cy = 4.0;
  const n = 22;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI;
    const ang = Math.atan2(ay * Math.cos(a), -ax * Math.sin(a));
    b.box(
      k % 2 ? PAL.butter : PAL.cream,
      1.35,
      0.7,
      0.85,
      { p: [Math.cos(a) * ax, cy + Math.sin(a) * ay, 0], r: [0, 0, ang] },
      0.28
    );
  }
  for (let k = 1; k < 14; k++) {
    const a = (k / 14) * Math.PI;
    b.sphere(
      [PAL.coral, PAL.butter, PAL.sky, PAL.mint][k % 4] as number,
      0.13,
      { p: [Math.cos(a) * 5.0, cy - 0.6 + Math.sin(a) * 1.3, 0.4] },
      8
    );
  }
  // Sign panel with a star emblem.
  b.cyl(PAL.cream, 0.14, 0.14, 0.8, { p: [-1.9, 5.95, 0] }, 10);
  b.cyl(PAL.cream, 0.14, 0.14, 0.8, { p: [1.9, 5.95, 0] }, 10);
  b.box(PAL.lilac, 5.4, 1.6, 0.55, { p: [0, 6.8, 0] }, 0.45);
  b.box(PAL.white, 5.0, 0.12, 0.62, { p: [0, 7.5, 0] }, 0.05);
  b.add(starGeometry(0.68, 0.32, 0.7), PAL.butter, { p: [0, 6.82, 0] });
  [-1, 1].forEach((s) => {
    b.sphere(PAL.coral, 0.26, { p: [s * 1.45, 6.82, 0] }, 12);
    b.sphere(PAL.sky, 0.2, { p: [s * 2.05, 6.82, 0] }, 12);
    b.sphere(PAL.mint, 0.15, { p: [s * 2.5, 6.82, 0] }, 12);
  });
  return b;
}

// ---------------------------------------------------------------------------------------------

function barrierParts(): { posts: Builder; arm: Builder } {
  const posts = new Builder();
  for (const side of [-1, 1]) {
    posts.box(PAL.cream, 1.0, 1.4, 1.0, { p: [side * 5.5, 0.7, 0] }, 0.3);
    posts.box(PAL.coral, 1.1, 0.3, 1.1, { p: [side * 5.5, 1.5, 0] }, 0.12);
  }
  posts.sphere(PAL.butter, 0.24, { p: [-5.5, 1.82, 0] }, 12);
  const arm = new Builder();
  const len = 10.4;
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    arm.box(
      i % 2 ? PAL.cream : PAL.coral,
      len / segs + 0.02,
      0.3,
      0.3,
      {
        p: [(i + 0.5) * (len / segs), 0, 0],
      },
      0.12
    );
  }
  arm.sphere(PAL.butter, 0.2, { p: [len + 0.05, 0, 0] }, 10);
  return { posts, arm };
}

interface StationNode {
  def: StationDefinition;
  pivot: Group;
  ring: Mesh;
  glow: Mesh;
  anim: number;
  pulse: number;
  model: Model | undefined;
  baseColor: Color;
  flash: number;
  flashColor: Color;
}

interface BarrierNode {
  zone: ZoneDef;
  arm: Group;
  open: boolean;
  s: number;
  angle: number;
}

export function createStations(): Stations {
  const group = new Group();
  const reduced = prefersReducedMotion();
  const confetti = new Confetti();
  group.add(confetti.mesh);

  const runtime: StationRuntime[] = [];
  const nodes = new Map<StationId, StationNode>();
  const p = new Vector3();
  const tg = new Vector3();
  const r = new Vector3();

  const ringGeo = new RingGeometry(1.4, 1.85, 56).rotateX(-Math.PI / 2);
  const glowGeo = new CircleGeometry(2.5, 40).rotateX(-Math.PI / 2);

  const frame = (t: number): Group => {
    const g = new Group();
    pointAt(t, p);
    tangentAt(t, tg);
    g.position.copy(p);
    g.rotation.y = Math.atan2(-tg.x, -tg.z);
    group.add(g);
    return g;
  };

  for (const def of STATIONS) {
    const zone = zoneOf(def.zone);
    const side = def.side === 'right' ? 1 : -1;
    const g = frame(def.roadT);
    const isGate = def.id === 'main-gate';
    const phi = phiFor(side);

    const pivot = new Group();
    let model: Model | undefined;
    if (isGate) {
      pivot.add(mainGate().mesh());
    } else {
      const factory = MODELS[def.id];
      model = factory?.(zone.accent, phi);
      const lateral = BOOTH_LATERAL + (model?.offset ?? 0);
      pivot.position.set(side * lateral, 0, 0);
      pivot.rotation.y = phi;
      pivot.add(model ? model.group : boothFor(def.id, zone.accent, phi).mesh());
      const shadow = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobShadowMat);
      shadow.scale.set(6.4, 1, 6.4);
      shadow.position.y = 0.06;
      pivot.add(shadow);
      // Plaza stone path from the curb to the booth (static, in road frame).
      const path = new Builder()
        .box(
          0xf6e6c6,
          lateral - ROAD_HALF_WIDTH - 1.2,
          0.09,
          2.2,
          {
            p: [side * (ROAD_HALF_WIDTH + 0.4 + (lateral - ROAD_HALF_WIDTH - 1.2) / 2), 0.045, 0],
          },
          0.04
        )
        .mesh(undefined, false, true);
      g.add(path);
    }
    g.add(pivot);

    const col = new Color(zone.accent);
    const ring = new Mesh(
      ringGeo,
      new MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const glow = new Mesh(
      glowGeo,
      new MeshBasicMaterial({
        map: blobTexture(),
        color: col,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      })
    );
    const lat = isGate ? 0 : side * BEACON_LATERAL;
    ring.position.set(lat, 0.2, 0);
    glow.position.set(lat, 0.1, 0);
    g.add(glow, ring);

    pointAt(def.roadT, p);
    rightAt(def.roadT, r);
    runtime.push({ def, anchor: new Vector3(p.x + r.x * lat, 0, p.z + r.z * lat) });
    nodes.set(def.id, {
      def,
      pivot,
      ring,
      glow,
      anim: -1,
      pulse: 0,
      model,
      baseColor: col.clone(),
      flash: 0,
      flashColor: new Color(),
    });
  }

  // Boom gates at the end of each zone.
  const barriers: BarrierNode[] = ZONES.map((zone) => {
    const g = frame(zone.barrierT);
    const { posts, arm } = barrierParts();
    g.add(posts.mesh());
    const pivot = new Group();
    pivot.position.set(-5.5, 1.15, 0);
    pivot.add(arm.mesh());
    g.add(pivot);
    const s = zone.barrierT * ROAD_LENGTH;
    return { zone, arm: pivot, open: false, s, angle: 0 };
  });

  const stationList = [...nodes.values()];

  return {
    group,
    runtime,
    setConfettiMax(n): void {
      confetti.maxBurst = n;
    },
    limitS(): number {
      for (const b of barriers) if (!b.open) return b.s - 2.3;
      return Infinity;
    },
    setZoneOpen(zone, open): void {
      const b = barriers.find((x) => x.zone.id === zone);
      if (b) b.open = open;
    },
    play(id, name): void {
      const node = nodes.get(id);
      const rt = runtime.find((x) => x.def.id === id);
      if (!node || !rt) return;
      const bounce = (): void => {
        if (!reduced) node.anim = 0;
      };
      const burst = (): void => {
        if (!reduced) confetti.burst(rt.anchor.x, 1.2, rt.anchor.z);
      };
      const ctx: ModelCtx = {
        bounce,
        confetti: burst,
        flash: (hex) => {
          node.flash = 1;
          node.flashColor.set(hex);
        },
      };
      if (node.model?.play(name, ctx)) return;
      bounce();
      burst();
      node.pulse = 1;
    },
    update(dt, time, near): void {
      confetti.update(dt);
      for (const n of stationList) {
        n.model?.update(dt, time);
        const isNear = near === n.def.id;
        const k = isNear ? 1 : 0;
        n.pulse = Math.max(0, n.pulse - dt * 1.2);
        const wave = Math.sin(time * (isNear ? 6 : 2) + n.def.roadT * 40);
        const s = 1 + wave * (isNear ? 0.09 : 0.035) + n.pulse * 0.25;
        n.ring.scale.set(s, 1, s);
        n.ring.position.y = reduced ? 0.2 : 0.2 + (0.5 + 0.5 * wave) * 0.12;
        (n.ring.material as MeshBasicMaterial).opacity = 0.62 + k * 0.38;
        n.flash = Math.max(0, n.flash - dt * 0.9);
        (n.ring.material as MeshBasicMaterial).color
          .copy(n.baseColor)
          .lerp(n.flashColor, n.flash > 0 ? Math.min(1, n.flash * 2) : 0);
        (n.glow.material as MeshBasicMaterial).opacity = 0.22 + k * 0.22 + n.pulse * 0.25;
        n.glow.scale.setScalar(1 + k * 0.15);
        if (n.anim >= 0) {
          n.anim += dt;
          const d = n.anim;
          if (d > 1.1) {
            n.anim = -1;
            n.pivot.scale.set(1, 1, 1);
          } else {
            const w = Math.sin(d * 14) * Math.exp(-d * 4.2);
            n.pivot.scale.set(1 - w * 0.07, 1 + w * 0.16, 1 - w * 0.07);
          }
        }
      }
      for (const b of barriers) {
        const target = b.open ? 1.4 : 0;
        const f = damp(reduced ? 20 : 3.2, dt);
        b.angle += (target - b.angle) * f;
        b.arm.rotation.z = b.angle;
      }
    },
  };
}
