import type { StationId } from '../../contracts.js';
import type { ApiClient } from '../api.js';
import type { Translate } from '../i18n.js';
import type { Messages } from '../locales/en.js';

/** Visitor-level state shared between the HUD, the world and the stations. */
export interface Services {
  /** Current car color (hex), as picked in the HUD. */
  carColor(): string;
  onColor(listener: (hex: string) => void): () => void;
  /** Changes the car color in the HUD and the world (it does not save anything). */
  setCarColor(hex: string): void;
  /** The visitor's saved locker as last seen from the server, or null. */
  locker(): VisitorLocker | null;
  setLocker(locker: VisitorLocker): void;
  /** True when the server already had a locker for this visitor when the page loaded. */
  lockerExistedAtLoad(): boolean;
}

export interface VisitorLocker {
  nickname: string;
  carColor: string;
}

export interface StationContext {
  services: Services;
  t: Translate;
  messages: Messages;
  api: ApiClient;
  /** Marks this stop done: updates progress, localStorage and opens the zone barrier when all are done. */
  complete(): void;
  /** Plays the 3D activity animation of this station. */
  celebrate(name: string): void;
}

export interface StationModule {
  id: StationId;
  /** Links shown under "Read more". */
  links: readonly { labelKey: LinkKey; href: string }[];
  render(container: HTMLElement, ctx: StationContext): Promise<void> | void;
  dispose?(): void;
}

export type LinkKey = keyof Messages['links'];
