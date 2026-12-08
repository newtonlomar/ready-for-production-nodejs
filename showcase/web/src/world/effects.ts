import { CapsuleGeometry, Color, InstancedMesh, Matrix4, Quaternion, Euler, Vector3 } from 'three';
import { PAL, instanceMat } from './materials.js';

const COUNT = 160;
const COLORS = [PAL.coral, PAL.butter, PAL.sky, PAL.lilac, PAL.mint, PAL.pink, PAL.peach].map(
  (c) => new Color(c)
);

/** Pooled confetti: one InstancedMesh of small capsules, integrated on the CPU. */
export class Confetti {
  readonly mesh: InstancedMesh;
  private readonly pos = new Float32Array(COUNT * 3);
  private readonly vel = new Float32Array(COUNT * 3);
  private readonly rot = new Float32Array(COUNT * 3);
  private readonly spin = new Float32Array(COUNT * 3);
  private readonly life = new Float32Array(COUNT);
  /** Upper bound for one burst (lowered on weak devices). */
  maxBurst = COUNT;
  private next = 0;
  private active = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly p = new Vector3();
  private readonly s = new Vector3(1, 1, 1);
  private readonly hidden = new Matrix4().makeScale(0, 0, 0);

  constructor() {
    this.mesh = new InstancedMesh(new CapsuleGeometry(0.06, 0.18, 2, 6), instanceMat, COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    for (let i = 0; i < COUNT; i++) {
      this.mesh.setMatrixAt(i, this.hidden);
      this.mesh.setColorAt(i, COLORS[i % COLORS.length] as Color);
    }
  }

  burst(x: number, y: number, z: number, amount = 54): void {
    amount = Math.min(amount, this.maxBurst);
    for (let n = 0; n < amount; n++) {
      const i = this.next;
      this.next = (this.next + 1) % COUNT;
      if ((this.life[i] ?? 0) <= 0) this.active++;
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 4;
      this.pos.set([x, y, z], i * 3);
      this.vel.set([Math.cos(a) * sp, 6 + Math.random() * 5, Math.sin(a) * sp], i * 3);
      this.rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
      this.spin.set(
        [(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14],
        i * 3
      );
      this.life[i] = 1.4 + Math.random() * 0.8;
    }
  }

  update(dt: number): void {
    if (this.active === 0) return;
    for (let i = 0; i < COUNT; i++) {
      const l = this.life[i] ?? 0;
      if (l <= 0) continue;
      const k = i * 3;
      const nl = l - dt;
      this.life[i] = nl;
      if (nl <= 0) {
        this.active--;
        this.mesh.setMatrixAt(i, this.hidden);
        continue;
      }
      this.vel[k + 1] = (this.vel[k + 1] ?? 0) - 14 * dt;
      const drag = 1 - 1.2 * dt;
      this.vel[k] = (this.vel[k] ?? 0) * drag;
      this.vel[k + 2] = (this.vel[k + 2] ?? 0) * drag;
      this.pos[k] = (this.pos[k] ?? 0) + (this.vel[k] ?? 0) * dt;
      this.pos[k + 1] = Math.max(0.1, (this.pos[k + 1] ?? 0) + (this.vel[k + 1] ?? 0) * dt);
      this.pos[k + 2] = (this.pos[k + 2] ?? 0) + (this.vel[k + 2] ?? 0) * dt;
      if ((this.pos[k + 1] ?? 0) <= 0.1) {
        this.vel[k + 1] = 0;
        this.spin[k] = 0;
        this.spin[k + 1] = 0;
        this.spin[k + 2] = 0;
      }
      this.rot[k] = (this.rot[k] ?? 0) + (this.spin[k] ?? 0) * dt;
      this.rot[k + 1] = (this.rot[k + 1] ?? 0) + (this.spin[k + 1] ?? 0) * dt;
      this.rot[k + 2] = (this.rot[k + 2] ?? 0) + (this.spin[k + 2] ?? 0) * dt;
      this.e.set(this.rot[k] ?? 0, this.rot[k + 1] ?? 0, this.rot[k + 2] ?? 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(Math.min(1, nl * 2));
      this.m.compose(
        this.p.set(this.pos[k] ?? 0, this.pos[k + 1] ?? 0, this.pos[k + 2] ?? 0),
        this.q,
        this.s
      );
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
