import './world/base.css';
import type { WorldApi } from './contracts.js';
import { mountMobile } from './mobile/index.js';
import { createUI } from './ui/index.js';

function hasWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2') ?? probe.getContext('webgl'));
  } catch {
    return false;
  }
}

/** No-op world used in text mode (no WebGL): the UI still gets a valid API. */
function createNullWorld(): WorldApi {
  return {
    on: () => () => undefined,
    setCarColor: () => undefined,
    setInputEnabled: () => undefined,
    setZoneOpen: () => undefined,
    playStationAnimation: () => undefined,
    dispose: () => undefined,
  };
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('world');
  const overlay = document.getElementById('ui');
  if (!(canvas instanceof HTMLCanvasElement) || !overlay) throw new Error('Missing #world or #ui');

  let world: WorldApi;
  if (hasWebGL()) {
    try {
      const { createWorld } = await import('./world/index.js');
      world = createWorld(canvas);
    } catch (error) {
      console.error('World failed to start, falling back to text mode', error);
      document.documentElement.dataset['webgl'] = 'off';
      world = createNullWorld();
    }
  } else {
    document.documentElement.dataset['webgl'] = 'off';
    world = createNullWorld();
  }
  if (document.documentElement.dataset['webgl'] !== 'off') mountMobile(world);
  // `?bare` hides the overlay (art-direction screenshots).
  if (!new URLSearchParams(location.search).has('bare')) createUI(world, overlay);
}

void boot();
