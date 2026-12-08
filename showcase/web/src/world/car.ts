import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { Builder } from './build.js';
import { PAL, blobShadowMat } from './materials.js';
import type { DriveInput } from './controls.js';
import {
  CORRIDOR_HALF_WIDTH,
  ROAD_LENGTH,
  closestT,
  lateralOffset,
  pointAt,
  rightAt,
  tangentAt,
} from './road.js';
import { angleDelta, clamp, damp, yawFromDir } from './util.js';

const MAX_FORWARD = 14;
const MAX_REVERSE = 5;
const WHEEL_R = 0.36;
/** The car is stopped this many metres short of the start / end of the road. */
const END_MARGIN = 1.8;

/** Chunky toy car (~2.2 m long): visuals plus hand-written arcade physics. */
export class Car {
  readonly root = new Group();
  readonly bodyMaterial = new MeshStandardMaterial({
    color: 0xff8f7a,
    roughness: 0.82,
    metalness: 0,
  });

  /** Position (x, z), heading and signed forward speed. */
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  /** Road progress (0..1) of the closest road point, updated every step. */
  t = 0;
  /** Lateral offset from road centre (right positive), updated every step. */
  lateral = 0;
  vx = 0;
  vz = 0;

  private readonly body = new Group();
  private readonly wheels: Array<{ pivot: Group; mesh: Group; front: boolean }> = [];
  private roll = 0;
  private rollV = 0;
  private pitch = 0;
  private pitchV = 0;
  private steerAngle = 0;
  private yawRate = 0;
  private prevSpeed = 0;
  private bump = 0;
  private readonly tmpT = new Vector3();
  private readonly tmpR = new Vector3();

  constructor() {
    const body = new Builder()
      .box(0xffffff, 1.3, 0.55, 2.2, { p: [0, 0.62, 0] }, 0.26)
      .box(0xffffff, 1.0, 0.36, 1.25, { p: [0, 1.0, -0.15] }, 0.18)
      .box(0xffffff, 1.08, 0.14, 1.35, { p: [0, 1.52, -0.15] }, 0.07)
      .box(0xffffff, 1.0, 0.08, 0.55, { p: [0, 0.93, 0.72] }, 0.04)
      .mesh(this.bodyMaterial);
    // Trim: windows, bumpers, lights, chassis, little antenna.
    const trim = new Builder()
      .box(PAL.window, 1.04, 0.42, 1.1, { p: [0, 1.26, -0.15] }, 0.12)
      .box(PAL.window, 0.8, 0.4, 1.34, { p: [0, 1.26, -0.15] }, 0.1)
      .box(PAL.cream, 1.34, 0.14, 0.18, { p: [0, 0.46, 1.1] }, 0.06)
      .box(PAL.cream, 1.34, 0.14, 0.18, { p: [0, 0.46, -1.1] }, 0.06)
      .box(PAL.ink, 1.1, 0.12, 2.0, { p: [0, 0.34, 0] }, 0.05)
      .sphere(PAL.butter, 0.11, { p: [0.4, 0.68, 1.1] }, 10)
      .sphere(PAL.butter, 0.11, { p: [-0.4, 0.68, 1.1] }, 10)
      .sphere(PAL.coral, 0.09, { p: [0.4, 0.68, -1.1] }, 8)
      .sphere(PAL.coral, 0.09, { p: [-0.4, 0.68, -1.1] }, 8)
      .cyl(PAL.cream, 0.025, 0.025, 0.5, { p: [-0.35, 1.8, -0.55] }, 6)
      .sphere(PAL.butter, 0.07, { p: [-0.35, 2.07, -0.55] }, 8)
      .mesh();
    this.body.add(body, trim);
    this.root.add(this.body);

    const wheelGeo = (): Builder => {
      const w = new Builder()
        .cyl(PAL.ink, WHEEL_R, WHEEL_R, 0.32, { r: [0, 0, Math.PI / 2] }, 24)
        .cyl(PAL.cream, WHEEL_R * 0.55, WHEEL_R * 0.55, 0.34, { r: [0, 0, Math.PI / 2] }, 16)
        .box(PAL.coral, 0.36, 0.1, 0.62, { p: [0, 0, 0] }, 0.03)
        .box(PAL.coral, 0.36, 0.62, 0.1, { p: [0, 0, 0] }, 0.03);
      return w;
    };
    const spots: Array<[number, number, boolean]> = [
      [0.64, 0.72, true],
      [-0.64, 0.72, true],
      [0.64, -0.72, false],
      [-0.64, -0.72, false],
    ];
    for (const [x, z, front] of spots) {
      const pivot = new Group();
      pivot.position.set(x, WHEEL_R, z);
      const mesh = new Group();
      mesh.add(wheelGeo().mesh());
      pivot.add(mesh);
      this.body.add(pivot);
      this.wheels.push({ pivot, mesh, front });
    }

    const shadow = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobShadowMat);
    shadow.scale.set(2.1, 1, 3.3);
    shadow.position.y = 0.08;
    this.root.add(shadow);
  }

  setColor(color: ColorRepresentation): void {
    this.bodyMaterial.color.set(color);
  }

  /** Places the car on the road at progress t, facing along the road. */
  placeAt(t: number, lateral = 0): void {
    pointAt(t, this.tmpT);
    rightAt(t, this.tmpR);
    this.x = this.tmpT.x + this.tmpR.x * lateral;
    this.z = this.tmpT.z + this.tmpR.z * lateral;
    tangentAt(t, this.tmpT);
    this.heading = yawFromDir(this.tmpT.x, this.tmpT.z);
    this.speed = 0;
    this.t = t;
    this.sync();
  }

  /**
   * Arcade physics step. `limitS` is the arc length (m) the car may not pass (closed barrier).
   */
  step(dt: number, input: DriveInput, limitS: number): void {
    const sp = this.speed;
    // Throttle / brake / drag.
    if (input.brake) {
      const dec = 34 * dt;
      this.speed = Math.abs(sp) <= dec ? 0 : sp - Math.sign(sp) * dec;
    } else if (input.throttle > 0 && sp > MAX_FORWARD * (input.speedCap ?? 1) + 0.3) {
      // Analog stick pushed less than fully: ease down to the speed it asks for.
      this.speed -= (3 + sp * 0.4) * dt;
    } else if (input.throttle > 0) {
      this.speed +=
        (sp < 0 ? 30 : 16 * (1 - Math.max(0, sp) / (MAX_FORWARD * 1.08))) * input.throttle * dt;
    } else if (input.throttle < 0) {
      this.speed += (sp > 0 ? -30 : -11) * -input.throttle * dt;
    } else {
      const dec = (1.4 + Math.abs(sp) * 0.55) * dt;
      this.speed = Math.abs(sp) <= dec ? 0 : sp - Math.sign(sp) * dec;
    }
    this.speed = clamp(this.speed, -MAX_REVERSE, MAX_FORWARD);

    // Steering scales with speed (none when standing still, a little less at top speed).
    const k =
      clamp(Math.abs(this.speed) / 3, 0, 1) * (1 - 0.3 * (Math.abs(this.speed) / MAX_FORWARD));
    const targetYawRate = input.steer * 2.1 * k * Math.sign(this.speed || 1);
    this.yawRate += (targetYawRate - this.yawRate) * damp(10, dt);
    this.heading += this.yawRate * dt;
    this.steerAngle += (input.steer * 0.5 - this.steerAngle) * damp(14, dt);

    const sx = Math.sin(this.heading);
    const sz = Math.cos(this.heading);
    this.x += sx * this.speed * dt;
    this.z += sz * this.speed * dt;

    // Corridor constraints.
    this.t = closestT(this.x, this.z);
    this.lateral = lateralOffset(this.x, this.z, this.t);
    tangentAt(this.t, this.tmpT);
    rightAt(this.t, this.tmpR);
    const over = Math.abs(this.lateral) - CORRIDOR_HALF_WIDTH;
    if (over > 0) {
      const dir = Math.sign(this.lateral);
      // Soft spring push-back plus a little speed loss and a nudge toward the road direction.
      const push = Math.min(over, over * 14 * dt + 0.02);
      this.x -= this.tmpR.x * dir * push;
      this.z -= this.tmpR.z * dir * push;
      const fwd = this.speed >= 0 ? 1 : -1;
      const want = yawFromDir(this.tmpT.x * fwd, this.tmpT.z * fwd);
      this.heading += angleDelta(this.heading, want) * damp(3.2, dt);
      const lat = sx * this.tmpR.x + sz * this.tmpR.z;
      if (lat * dir > 0.05) {
        this.speed *= Math.exp(-2.6 * dt);
        this.bump = clamp(this.bump + dir * 0.9 * dt * 10, -1, 1);
      }
    }

    // Walls at both road ends and at closed barriers.
    const s = this.t * ROAD_LENGTH;
    const maxS = Math.min(limitS, ROAD_LENGTH - END_MARGIN);
    const minS = END_MARGIN;
    const prog = this.speed * (sx * this.tmpT.x + sz * this.tmpT.z);
    if (s > maxS) {
      const d = Math.min(s - maxS, Math.max(0.05, (s - maxS) * 12 * dt));
      this.x -= this.tmpT.x * d;
      this.z -= this.tmpT.z * d;
      if (prog > 0) this.speed *= Math.exp(-14 * dt);
    } else if (s < minS) {
      const d = Math.min(minS - s, Math.max(0.05, (minS - s) * 12 * dt));
      this.x += this.tmpT.x * d;
      this.z += this.tmpT.z * d;
      if (prog < 0) this.speed *= Math.exp(-14 * dt);
    }

    this.vx = sx * this.speed;
    this.vz = sz * this.speed;
    this.t = closestT(this.x, this.z);
    this.lateral = lateralOffset(this.x, this.z, this.t);

    // Visual springs: roll on turns, pitch on acceleration.
    const accel = dt > 0 ? (this.speed - this.prevSpeed) / dt : 0;
    this.prevSpeed = this.speed;
    const rollTarget = clamp(this.yawRate * this.speed * 0.011, -0.14, 0.14) + this.bump * 0.08;
    const pitchTarget = clamp(-accel * 0.0045, -0.1, 0.1);
    this.rollV += ((rollTarget - this.roll) * 70 - this.rollV * 9) * dt;
    this.roll += this.rollV * dt;
    this.pitchV += ((pitchTarget - this.pitch) * 70 - this.pitchV * 9) * dt;
    this.pitch += this.pitchV * dt;
    this.bump *= Math.exp(-6 * dt);

    // Wheels.
    const spin = (this.speed / WHEEL_R) * dt;
    for (const w of this.wheels) {
      w.mesh.rotation.x += spin;
      if (w.front) w.pivot.rotation.y = this.steerAngle;
    }
    this.sync();
  }

  private sync(): void {
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.heading;
    this.body.rotation.set(this.pitch, 0, this.roll);
  }
}
