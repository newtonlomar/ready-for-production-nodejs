import type { StationId } from '../../contracts.js';
import { createLockerKeys } from './locker-keys.js';
import { createLockers } from './lockers.js';
import { createMainGate } from './main-gate.js';
import { createParkMap } from './park-map.js';
import { createTicketBooth } from './ticket-booth.js';
import type { StationModule } from './types.js';

/** Registry of implemented stations. Each call returns a fresh instance (panel and text mode may both render one). */
const FACTORIES: Partial<Record<StationId, () => StationModule>> = {
  'main-gate': createMainGate,
  'ticket-booth': createTicketBooth,
  'park-map': createParkMap,
  lockers: createLockers,
  'locker-keys': createLockerKeys,
};

export function createStationModule(id: StationId): StationModule | null {
  return FACTORIES[id]?.() ?? null;
}
