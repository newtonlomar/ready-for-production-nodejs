import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type ColorRepresentation,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { vertexMat } from './materials.js';

const Y_AXIS = new Vector3(0, 1, 0);

export interface Xf {
  p?: readonly [number, number, number];
  r?: readonly [number, number, number];
  s?: readonly [number, number, number] | number;
}

/**
 * Collects rounded primitives with baked vertex colours and merges them into ONE geometry
 * (one draw call). Supports a push/pop local frame so icons can be authored at the origin.
 */
export class Builder {
  private readonly parts: BufferGeometry[] = [];
  private readonly frames: { o: Vector3; s: number; yaw: number }[] = [
    { o: new Vector3(), s: 1, yaw: 0 },
  ];
  private readonly qy = new Quaternion();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly pv = new Vector3();
  private readonly sv = new Vector3();
  private readonly col = new Color();

  /** Enters a local frame (offset, uniform scale, yaw), so icons can be authored at the origin. */
  push(offset: readonly [number, number, number], scale = 1, yaw = 0): this {
    const f = this.frames[this.frames.length - 1];
    if (!f) return this;
    const o = new Vector3(offset[0] * f.s, offset[1] * f.s, offset[2] * f.s)
      .applyAxisAngle(Y_AXIS, f.yaw)
      .add(f.o);
    this.frames.push({ o, s: f.s * scale, yaw: f.yaw + yaw });
    return this;
  }

  pop(): this {
    if (this.frames.length > 1) this.frames.pop();
    return this;
  }

  add(source: BufferGeometry, color: ColorRepresentation, xf: Xf = {}): this {
    const f = this.frames[this.frames.length - 1];
    if (!f) return this;
    let g = source;
    if (g.index) {
      g = g.toNonIndexed();
      source.dispose();
    }
    g.deleteAttribute('uv');
    const [px, py, pz] = xf.p ?? [0, 0, 0];
    const [rx, ry, rz] = xf.r ?? [0, 0, 0];
    const s = xf.s ?? 1;
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.qy.setFromAxisAngle(Y_AXIS, f.yaw);
    this.q.premultiply(this.qy);
    this.pv
      .set(px * f.s, py * f.s, pz * f.s)
      .applyQuaternion(this.qy)
      .add(f.o);
    if (typeof s === 'number') this.sv.setScalar(s * f.s);
    else this.sv.set(s[0] * f.s, s[1] * f.s, s[2] * f.s);
    this.m.compose(this.pv, this.q, this.sv);
    g.applyMatrix4(this.m);
    this.col.set(color);
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = this.col.r;
      arr[i * 3 + 1] = this.col.g;
      arr[i * 3 + 2] = this.col.b;
    }
    g.setAttribute('color', new Float32BufferAttribute(arr, 3));
    this.parts.push(g);
    return this;
  }

  box(
    color: ColorRepresentation,
    w: number,
    h: number,
    d: number,
    xf: Xf = {},
    radius = Math.min(w, h, d) * 0.28
  ): this {
    return this.add(new RoundedBoxGeometry(w, h, d, 3, radius), color, xf);
  }

  cyl(
    color: ColorRepresentation,
    rTop: number,
    rBottom: number,
    h: number,
    xf: Xf = {},
    seg = 28
  ): this {
    return this.add(new CylinderGeometry(rTop, rBottom, h, seg, 1), color, xf);
  }

  sphere(color: ColorRepresentation, r: number, xf: Xf = {}, seg = 20): this {
    return this.add(new SphereGeometry(r, seg, Math.max(8, seg >> 1)), color, xf);
  }

  torus(
    color: ColorRepresentation,
    radius: number,
    tube: number,
    xf: Xf = {},
    arc = Math.PI * 2
  ): this {
    return this.add(new TorusGeometry(radius, tube, 12, 36, arc), color, xf);
  }

  geometry(): BufferGeometry {
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!merged) throw new Error('Builder: nothing to merge');
    return merged;
  }

  mesh(material: Material = vertexMat, cast = true, receive = true): Mesh {
    const mesh = new Mesh(this.geometry(), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}
