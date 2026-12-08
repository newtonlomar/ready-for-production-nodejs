import type { Group } from 'three';

/** Services the station gives to a detailed model. */
export interface ModelCtx {
  /** Default squash-and-stretch bounce of the whole booth. */
  bounce(): void;
  confetti(): void;
  /** Flashes the beacon ring on the ground in this colour. */
  flash(hex: number): void;
}

export interface Model {
  /** Extra metres to push the booth away from the road (large showpieces). */
  offset?: number;
  /** Added to the booth pivot (origin on the ground, front = +Z). */
  group: Group;
  /** Returns true when the animation name is handled by the model. */
  play(name: string, ctx: ModelCtx): boolean;
  update(dt: number, time: number): void;
}

export type ModelFactory = (accent: number, phi: number) => Model;
