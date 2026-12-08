import type { StationId } from '../../contracts.js';
import type { ModelFactory } from './types.js';

/** Detailed station models; stations without an entry use the generic kiosk. */
export const MODELS: Partial<Record<StationId, ModelFactory>> = {};
