import type { StationId } from '../../contracts.js';
import { createContainerDock } from './container-dock.js';
import { createControlTower } from './control-tower.js';
import { createFerrisWheel } from './ferris-wheel.js';
import { createLogFlume } from './log-flume.js';
import { createHallOfFame } from './hall-of-fame.js';
import { createHighStriker } from './high-striker.js';
import { createLockerKeys } from './locker-keys.js';
import { createLockers } from './lockers.js';
import { createPopcorn } from './popcorn.js';
import { createRollerCoaster } from './roller-coaster.js';
import { createSafetyInspection } from './safety-inspection.js';
import { createTurnstile } from './turnstile.js';
import { createWristband } from './wristband.js';
import type { ModelFactory } from './types.js';

/** Detailed station models; stations without an entry use the generic kiosk. */
export const MODELS: Partial<Record<StationId, ModelFactory>> = {
  lockers: createLockers,
  'locker-keys': createLockerKeys,
  popcorn: createPopcorn,
  turnstile: createTurnstile,
  wristband: createWristband,
  'roller-coaster': createRollerCoaster,
  'ferris-wheel': createFerrisWheel,
  'log-flume': createLogFlume,
  'safety-inspection': createSafetyInspection,
  'high-striker': createHighStriker,
  'container-dock': createContainerDock,
  'control-tower': createControlTower,
  'hall-of-fame': createHallOfFame,
};
