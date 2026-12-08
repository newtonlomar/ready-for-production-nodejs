import type { WebGLRenderer } from 'three';

/** Tiny dev-only readout (`?debug`): FPS, draw calls, triangles, road progress. */
export function createDebugReadout(
  renderer: WebGLRenderer,
  extra: () => string = () => ''
): {
  tick(now: number, t: number, speed: number): void;
  dispose(): void;
} {
  const el = document.createElement('div');
  const s = el.style;
  s.position = 'fixed';
  s.top = '8px';
  s.left = '8px';
  s.padding = '4px 8px';
  s.font = '12px/1.4 ui-monospace, Menlo, monospace';
  s.color = '#4a4560';
  s.background = 'rgba(255, 250, 242, 0.8)';
  s.borderRadius = '8px';
  s.zIndex = '20';
  s.pointerEvents = 'none';
  s.whiteSpace = 'pre';
  el.dataset['debug'] = 'world';
  document.body.appendChild(el);
  let frames = 0;
  let since = performance.now();
  return {
    tick(now, t, speed): void {
      frames++;
      if (now - since < 500) return;
      const fps = Math.round((frames * 1000) / (now - since));
      frames = 0;
      since = now;
      const i = renderer.info;
      el.textContent = `${fps} fps  ${i.render.calls} calls  ${Math.round(i.render.triangles / 1000)}k tris\nt=${t.toFixed(3)}  ${speed.toFixed(1)} m/s  geo ${i.memory.geometries}\n${extra()}`;
    },
    dispose(): void {
      el.remove();
    },
  };
}
