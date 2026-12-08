import type { StationId } from '../../contracts.js';
import type { ApiClient } from '../api.js';
import type { Translate } from '../i18n.js';
import type { Messages } from '../locales/en.js';

export interface StationContext {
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
