import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  Object3D,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { StationId, WorldApi, WorldEvents, ZoneId } from '../contracts.js';
import { Car } from './car.js';
import { CameraRig } from './camera.js';
import { Controls } from './controls.js';
import { createDebugReadout } from './debug.js';
import { PAL } from './materials.js';
import { QualityGovernor, TIERS, detectTier, type Tier } from './quality.js';
import { ROAD_BOUNDS, ROAD_LENGTH, tangentAt } from './road.js';
import { createRoadMeshes } from './roadMesh.js';
import { createScenery, type Footprint, type Reserved } from './scenery.js';
import { INTERACTION_RADIUS, STATIONS, ZONES, createStations } from './stations.js';
import { angleDelta, clamp, prefersReducedMotion, yawFromDir } from './util.js';

export { STATIONS } from './stations.js';

type Listeners = { [K in keyof WorldEvents]: Set<WorldEvents[K]> };

const BIG_STATIONS = new Set<StationId>([
  'roller-coaster',
  'ferris-wheel',
  'log-flume',
  'safety-inspection',
  'container-dock',
  'control-tower',
  'hall-of-fame',
]);
const SPEED_EVENT_INTERVAL = 0.1;
const SHADOW_EXTENT = 20; // 40 m frustum
const SUN_OFFSET = new Vector3(-14, 26, 10);

const isUnder = (o: Object3D, root: Object3D): boolean => {
  for (let a: Object3D | null = o; a; a = a.parent) if (a === root) return true;
  return false;
};

/** Builds the whole toy park on `canvas` and returns the API the UI talks to. */
export function createWorld(canvas: HTMLCanvasElement): WorldApi {
  const params = new URLSearchParams(location.search);
  const reduced = prefersReducedMotion();

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  // three r187 removed PCFSoftShadowMap: PCFShadowMap is the soft filtered one now.
  renderer.shadowMap.type = PCFShadowMap;

  const skyColor = new Color(PAL.fog);
  const scene = new Scene();
  scene.background = skyColor;
  const topView = params.get('view') === 'top';
  if (!topView) scene.fog = new Fog(skyColor, 70, 230);

  scene.add(new HemisphereLight(0xf0f6ff, 0xffd2a0, 1.8));
  const sun = new DirectionalLight(0xffdcae, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); // resized by the quality tier
  const sc = sun.shadow.camera;
  sc.left = -SHADOW_EXTENT;
  sc.right = SHADOW_EXTENT;
  sc.top = SHADOW_EXTENT;
  sc.bottom = -SHADOW_EXTENT;
  sc.near = 1;
  sc.far = 80;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // ---- World content ----
  const stations = createStations();
  const footprints: Footprint[] = stations.runtime.map((s) => ({
    x: s.anchor.x,
    z: s.anchor.z,
    r: BIG_STATIONS.has(s.def.id) ? 19 : 11,
  }));
  const reserved: Reserved[] = [
    ...STATIONS.map((s) => ({ s: s.roadT * ROAD_LENGTH, r: 9 })),
    ...ZONES.map((z) => ({ s: z.barrierT * ROAD_LENGTH, r: 6 })),
  ];
  const scenery = createScenery(footprints, reserved);
  scene.add(createRoadMeshes(), scenery.group, stations.group);

  const car = new Car();
  scene.add(car.root);
  const camParam = params.get('cam');
  const startT =
    camParam !== null && Number.isFinite(Number(camParam))
      ? Math.min(0.995, Math.max(0.003, Number(camParam)))
      : 0.012;
  car.placeAt(startT);
  // `?cam=<t>` is a debug shortcut: it also opens every barrier (unless `&closed`).
  if (camParam !== null && params.get('closed') === null)
    for (const z of ZONES) stations.setZoneOpen(z.id, true);

  const controls = new Controls(canvas);
  const rig = new CameraRig(reduced);
  const topCam = new PerspectiveCamera(40, 1, 1, 1200);
  const activeCamera = (): PerspectiveCamera => (topView ? topCam : rig.camera);

  // ---- Quality tier ----
  // Shadow casters outside the car and the large rides, switched off on weak devices.
  const casters: Mesh[] = [];
  const bigAnchors = stations.runtime
    .filter((s) => BIG_STATIONS.has(s.def.id))
    .map((s) => s.anchor);
  scene.updateMatrixWorld(true);
  const here = new Vector3();
  scene.traverse((o) => {
    if (!(o instanceof Mesh) || !o.castShadow) return;
    for (let a: Object3D | null = o; a; a = a.parent) if (a === car.root) return;
    let keep = false;
    if (!isUnder(o, scenery.group)) {
      o.getWorldPosition(here);
      keep = bigAnchors.some((b) => Math.hypot(b.x - here.x, b.z - here.z) < 19);
    }
    if (!keep) casters.push(o);
  });
  let shadowSize = 2048;
  let tier: Tier = detectTier(params);
  const applyTier = (next: Tier): void => {
    tier = next;
    const t = TIERS[next];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, t.pixelRatioCap));
    if (t.shadowMapSize !== shadowSize) {
      shadowSize = t.shadowMapSize;
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    for (const m of casters) m.castShadow = !t.selectiveShadows;
    scenery.setDensity(t.decor);
    stations.setConfettiMax(t.confettiMax);
  };
  const governor = new QualityGovernor(tier, params.has('quality'), applyTier);

  const resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    rig.resize(w, h);
    topCam.aspect = w / Math.max(1, h);
    topCam.updateProjectionMatrix();
  };
  // iOS reports the old size right after a rotation: measure again once the browser settled.
  const onRotate = (): void => {
    resize();
    setTimeout(resize, 250);
  };

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', onRotate);
  applyTier(tier);
  resize();

  const roadDir = new Vector3();
  const roadYawAt = (t: number): number => {
    tangentAt(t, roadDir);
    return yawFromDir(roadDir.x, roadDir.z);
  };
  rig.snap(car.x, car.z, roadYawAt(startT));
  {
    const cx = (ROAD_BOUNDS.minX + ROAD_BOUNDS.maxX) / 2;
    const cz = (ROAD_BOUNDS.minZ + ROAD_BOUNDS.maxZ) / 2;
    topCam.position.set(cx, 560, cz + 120);
    topCam.lookAt(cx, 0, cz);
  }

  // ---- Events ----
  const listeners: Listeners = { nearStation: new Set(), speed: new Set() };
  const emit = <K extends keyof WorldEvents>(
    event: K,
    ...args: Parameters<WorldEvents[K]>
  ): void => {
    for (const l of listeners[event]) (l as (...a: Parameters<WorldEvents[K]>) => void)(...args);
  };
  let near: StationId | null = null;
  let speedTimer = 0;

  const autodrive = params.has('autodrive');
  const debug = params.has('debug')
    ? createDebugReadout(
        renderer,
        () => `${tier} px${renderer.getPixelRatio().toFixed(2)} sh${shadowSize}`
      )
    : undefined;

  // ---- Loop ----
  let last = performance.now();
  let time = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    time += dt;

    const input = controls.poll(car.heading, rig.heading);
    if (autodrive) {
      // Debug autopilot (`?autodrive`): follows the road at full throttle.
      input.throttle = 1;
      input.steer = clamp(
        angleDelta(car.heading, roadYawAt(Math.min(1, car.t + 0.012))) * 2.5,
        -1,
        1
      );
    }
    car.step(dt, input, stations.limitS());
    rig.update(dt, car.x, car.z, car.vx, car.vz, car.speed, roadYawAt(car.t));

    // Nearest station inside the interaction radius (with a little hysteresis).
    let best: StationId | null = null;
    let bd = Infinity;
    for (const s of stations.runtime) {
      const dx = s.anchor.x - car.x;
      const dz = s.anchor.z - car.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const limit = s.def.id === near ? INTERACTION_RADIUS + 0.6 : INTERACTION_RADIUS;
      if (d < limit && d < bd) {
        bd = d;
        best = s.def.id;
      }
    }
    if (best !== near) {
      near = best;
      emit('nearStation', near);
    }

    speedTimer += dt;
    if (speedTimer >= SPEED_EVENT_INTERVAL) {
      speedTimer = 0;
      emit('speed', Math.abs(car.speed));
    }

    stations.update(dt, time, near);
    scenery.update(time);

    // Sun follows the focus point, snapped to shadow texels to avoid shimmering.
    const f = rig.focus;
    const texel = (SHADOW_EXTENT * 2) / shadowSize;
    const sx = Math.round(f.x / texel) * texel;
    const sz = Math.round(f.z / texel) * texel;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + SUN_OFFSET.x, SUN_OFFSET.y, sz + SUN_OFFSET.z);
    sun.target.updateMatrixWorld();

    renderer.render(scene, activeCamera());
    governor.tick(now);
    debug?.tick(now, car.t, car.speed);
  };

  // Debug: `?anim=<station>:<name>` triggers a station animation shortly after start.
  const animParam = params.get('anim');
  if (animParam) {
    const cut = animParam.indexOf(':');
    const id = animParam.slice(0, cut);
    const name = animParam.slice(cut + 1);
    if (id && name) setTimeout(() => stations.play(id as StationId, name), 400);
  }

  const start = (): void => {
    last = performance.now();
    renderer.setAnimationLoop(frame);
  };
  const onVisibility = (): void => {
    if (document.hidden) renderer.setAnimationLoop(null);
    else start();
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (!document.hidden) start();

  return {
    on(event, listener) {
      (listeners[event] as Set<typeof listener>).add(listener);
      return () => {
        (listeners[event] as Set<typeof listener>).delete(listener);
      };
    },
    setCarColor(hex: string): void {
      car.setColor(hex);
    },
    setInputEnabled(enabled: boolean): void {
      controls.setEnabled(enabled);
    },
    setZoneOpen(zone: ZoneId, open: boolean): void {
      stations.setZoneOpen(zone, open);
    },
    playStationAnimation(id: StationId, name: string): void {
      stations.play(id, name);
    },
    dispose(): void {
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', onRotate);
      document.removeEventListener('visibilitychange', onVisibility);
      controls.dispose();
      debug?.dispose();
      renderer.dispose();
      for (const set of Object.values(listeners)) set.clear();
    },
  };
}
