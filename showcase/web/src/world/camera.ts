import { PerspectiveCamera, Vector3 } from 'three';
import { angleDelta, clamp, damp } from './util.js';

const FOV = 40;
const PITCH = (58 * Math.PI) / 180;
const BASE_DISTANCE = 35; // ~30 m high at 58 degrees
const MIN_VISIBLE_WIDTH = 15; // metres of ground visible at the car, keeps portrait phones framed
const AHEAD_LANDSCAPE = 3.5; // metres of road the view is pushed ahead of the car
const AHEAD_PORTRAIT = 8.5; // portrait phones are tall: show much more road ahead, car sits low

/** Smooth chase camera: tilted top-down, follows the car with look-ahead. */
export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 600);
  private yaw = 0;
  private readonly look = new Vector3();
  private readonly goal = new Vector3();
  private distance = BASE_DISTANCE;
  private aspect = 1;
  private ahead = AHEAD_LANDSCAPE;
  private first = true;

  constructor(private readonly reduced: boolean) {}

  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 0 for landscape/desktop .. 1 for tall portrait phones. */
  private portrait(): number {
    return clamp((1.05 - this.aspect) / 0.55, 0, 1);
  }

  /** Yaw (radians) of the view: the world direction that points to the top of the screen. */
  get heading(): number {
    return this.yaw;
  }

  /** Distance multiplier so the road stays framed in narrow (portrait) viewports. */
  private framing(): number {
    const width = 2 * BASE_DISTANCE * Math.tan((FOV * Math.PI) / 360) * this.aspect;
    return clamp(MIN_VISIBLE_WIDTH / width, 1, 2);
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
    // Smoothly follow the orientation (a rotating phone must not make the view jump).
    this.ahead +=
      (AHEAD_LANDSCAPE + this.portrait() * (AHEAD_PORTRAIT - AHEAD_LANDSCAPE) - this.ahead) *
      damp(2.5, dt);
    // Look down the road so the car sits in the lower part of the frame.
    this.goal.set(
      carX + vx * ahead + Math.sin(roadYaw) * this.ahead,
      0,
      carZ + vz * ahead + Math.cos(roadYaw) * this.ahead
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
    this.ahead = AHEAD_LANDSCAPE + this.portrait() * (AHEAD_PORTRAIT - AHEAD_LANDSCAPE);
    this.look.set(x + Math.sin(roadYaw) * this.ahead, 0, z + Math.cos(roadYaw) * this.ahead);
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
