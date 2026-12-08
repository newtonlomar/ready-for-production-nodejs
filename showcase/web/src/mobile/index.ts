import type { WorldApi } from '../contracts.js';
import { mountActionButton } from './action-button.js';

/** Mounts the touch-only overlay pieces that live outside the world (the stick is created by the world itself). */
export function mountMobile(world: WorldApi): () => void {
  // iOS Safari: pinch on the game layer would zoom the whole page; UI panels keep native behaviour.
  const noPinch = (e: Event): void => {
    if (e.target instanceof HTMLCanvasElement) e.preventDefault();
  };
  document.addEventListener('gesturestart', noPinch);
  const unmountAction = mountActionButton(world);
  return () => {
    document.removeEventListener('gesturestart', noPinch);
    unmountAction();
  };
}
