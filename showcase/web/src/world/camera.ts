import { PerspectiveCamera, Vector3 } from 'three';
import { angleDelta, clamp, damp } from './util.js';

const FOV = 40;
const PITCH = (56 * Math.PI) / 180;
const BASE_DISTANCE = 22.5; // ~18.7 m high at 56 degrees
const MIN_VISIBLE_WIDTH = 24; // metres of ground visible at the car, keeps portrait phones framed

/** Smooth chase camera: tilted top-down, follows the car with look-ahead. */
export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 600);
  private yaw = 0;
  private readonly look = new Vector3();
  private readonly goal = new Vector3();
  private distance = BASE_DISTANCE;
  private aspect = 1;
  private first = true;

  constructor(private readonly reduced: boolean) {}

  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Distance multiplier so the road stays framed in narrow (portrait) viewports. */
  private framing(): number {
    const width = 2 * BASE_DISTANCE * Math.tan((FOV * Math.PI) / 360) * this.aspect;
    return clamp(MIN_VISIBLE_WIDTH / width, 1, 3.2);
  }

  update(
    dt: number,
    carX: number,
    carZ: number,
    vx: number,
    vz: number,
    speed: number,
    roadYaw: number
  ): void {
    const ahead = this.reduced ? 0.18 : 0.38;
    // Look a few metres down the road so the car sits in the lower half of the frame.
    this.goal.set(
      carX + vx * ahead + Math.sin(roadYaw) * 3.5,
      0,
      carZ + vz * ahead + Math.cos(roadYaw) * 3.5
    );
    const zoom = this.reduced ? 0 : Math.abs(speed) * 0.28;
    const wantDist = (BASE_DISTANCE + zoom) * this.framing();
    if (this.first) {
      this.look.copy(this.goal);
      this.yaw = roadYaw;
      this.distance = wantDist;
      this.first = false;
    }
    this.look.x += (this.goal.x - this.look.x) * damp(this.reduced ? 3 : 4.5, dt);
    this.look.z += (this.goal.z - this.look.z) * damp(this.reduced ? 3 : 4.5, dt);
    this.yaw += angleDelta(this.yaw, roadYaw) * damp(this.reduced ? 0.6 : 1.1, dt);
    this.distance += (wantDist - this.distance) * damp(2, dt);
    this.place();
  }

  snap(x: number, z: number, roadYaw: number): void {
    this.look.set(x + Math.sin(roadYaw) * 3.5, 0, z + Math.cos(roadYaw) * 3.5);
    this.goal.copy(this.look);
    this.yaw = roadYaw;
    this.distance = BASE_DISTANCE * this.framing();
    this.first = false;
    this.place();
  }

  private place(): void {
    const horiz = this.distance * Math.cos(PITCH);
    this.camera.position.set(
      this.look.x - Math.sin(this.yaw) * horiz,
      this.distance * Math.sin(PITCH),
      this.look.z - Math.cos(this.yaw) * horiz
    );
    this.camera.lookAt(this.look);
  }

  get focus(): Vector3 {
    return this.look;
  }
}
