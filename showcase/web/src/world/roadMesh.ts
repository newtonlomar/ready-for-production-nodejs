import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  CylinderGeometry,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL, instanceMat, mat, vertexMat } from './materials.js';
import { ROAD_HALF_WIDTH, ROAD_LENGTH, SAMPLES, pointAt, sampleAt } from './road.js';

type Profile = ReadonlyArray<readonly [number, number]>;

/** Sweeps a 2D (lateral, height) profile along samples [i0, i1]. */
function sweep(
  profile: Profile,
  i0: number,
  i1: number,
  closed: boolean,
  color?: Color
): BufferGeometry {
  const rows = i1 - i0 + 1;
  const cols = profile.length;
  const pos: number[] = [];
  const col: number[] = [];
  for (let r = 0; r < rows; r++) {
    const s = sampleAt(i0 + r);
    const rx = -s.tz;
    const rz = s.tx;
    for (const [lat, h] of profile) {
      pos.push(s.x + rx * lat, h, s.z + rz * lat);
      if (color) col.push(color.r, color.g, color.b);
    }
  }
  const idx: number[] = [];
  const segs = closed ? cols : cols - 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let k = 0; k < segs; k++) {
      const a = r * cols + k;
      const b = r * cols + ((k + 1) % cols);
      const c = (r + 1) * cols + k;
      const d = (r + 1) * cols + ((k + 1) % cols);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  if (color) g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const HW = ROAD_HALF_WIDTH;
/** Chunky rounded curb: inner wall, domed top, outer wall (side = +1 right, -1 left). */
const curbProfile = (side: 1 | -1): Profile => {
  const pts: Array<[number, number]> = [
    [0, 0.02],
    [0, 0.2],
    [0.07, 0.31],
    [0.2, 0.37],
    [0.36, 0.37],
    [0.5, 0.31],
    [0.57, 0.2],
    [0.57, 0.02],
  ];
  const base = HW - 0.05;
  const mapped = pts.map(([l, h]) => [side * (base + l), h] as const);
  return side === 1 ? mapped : [...mapped].reverse();
};

/** Road ribbon, soft shoulder, candy-striped curbs and dashed centre dots. */
export function createRoadMeshes(): Group {
  const group = new Group();

  const road = new Mesh(
    sweep(
      [
        [-HW, 0.04],
        [HW, 0.04],
      ],
      0,
      SAMPLES,
      false
    ),
    mat(PAL.road, 0.95)
  );
  road.receiveShadow = true;
  group.add(road);

  for (const side of [-1, 1]) {
    const line = new Mesh(
      sweep(
        [
          [side * 3.3 - 0.08, 0.052],
          [side * 3.3 + 0.08, 0.052],
        ],
        0,
        SAMPLES,
        false
      ),
      mat(0xf3c79a, 0.95)
    );
    line.receiveShadow = true;
    group.add(line);
  }

  const shoulder = new Mesh(
    sweep(
      [
        [-HW - 2.4, 0.012],
        [-HW - 0.4, 0.03],
        [HW + 0.4, 0.03],
        [HW + 2.4, 0.012],
      ],
      0,
      SAMPLES,
      false
    ),
    mat(PAL.shoulder, 0.95)
  );
  shoulder.receiveShadow = true;
  group.add(shoulder);

  const stripe = 4;
  const stripeColors = [new Color(PAL.coral), new Color(PAL.cream)];
  const parts: BufferGeometry[] = [];
  for (const side of [1, -1] as const) {
    const profile = curbProfile(side);
    for (let i = 0, n = 0; i < SAMPLES; i += stripe, n++) {
      const c = stripeColors[n % 2];
      parts.push(sweep(profile, i, Math.min(SAMPLES, i + stripe), true, c));
    }
  }
  const curbs = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  const curbMesh = new Mesh(curbs, vertexMat);
  curbMesh.castShadow = true;
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // Dashed centre dots (soft butter pills).
  const spacing = 5;
  const count = Math.floor(ROAD_LENGTH / spacing);
  const dots = new InstancedMesh(new CylinderGeometry(0.2, 0.2, 0.05, 14), instanceMat, count);
  dots.receiveShadow = true;
  const m = new Matrix4();
  const p = new Vector3();
  const q = new Quaternion();
  const sc = new Vector3(1, 1, 2.2);
  const butter = new Color(PAL.butter);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    pointAt(t, p);
    const s = sampleAt(Math.round(t * SAMPLES));
    q.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(s.tx, s.tz));
    p.y = 0.07;
    m.compose(p, q, sc);
    dots.setMatrixAt(i, m);
    dots.setColorAt(i, butter);
  }
  group.add(dots);
  return group;
}
