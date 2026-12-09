import type { StationId, WorldApi, ZoneId } from '../contracts.js';
import { readStorage, writeStorage } from './storage.js';

export const ZONES: readonly ZoneId[] = [
  'entrance',
  'foundations',
  'speed',
  'identity',
  'async',
  'quality',
  'operations',
];

/** Station order follows the learning order of the park (see showcase/LLMs/DESIGN.md). */
export const STATIONS: readonly { id: StationId; zone: ZoneId }[] = [
  { id: 'main-gate', zone: 'entrance' },
  { id: 'ticket-booth', zone: 'entrance' },
  { id: 'park-map', zone: 'entrance' },
  { id: 'lockers', zone: 'foundations' },
  { id: 'locker-keys', zone: 'foundations' },
  { id: 'popcorn', zone: 'speed' },
  { id: 'turnstile', zone: 'speed' },
  { id: 'wristband', zone: 'identity' },
  { id: 'roller-coaster', zone: 'async' },
  { id: 'ferris-wheel', zone: 'async' },
  { id: 'log-flume', zone: 'async' },
  { id: 'safety-inspection', zone: 'quality' },
  { id: 'high-striker', zone: 'quality' },
  { id: 'container-dock', zone: 'operations' },
  { id: 'control-tower', zone: 'operations' },
  { id: 'hall-of-fame', zone: 'operations' },
];

/**
 * Stops whose panel is not built yet: they open a "Coming soon" panel and never block a zone.
 * Remove an id from here when its panel arrives and the gating applies to it again.
 */
export const STUBBED: ReadonlySet<StationId> = new Set<StationId>([
  'roller-coaster',
  'ferris-wheel',
  'log-flume',
  'safety-inspection',
  'high-striker',
  'container-dock',
  'control-tower',
  'hall-of-fame',
]);

export function zoneOf(id: StationId): ZoneId {
  return STATIONS.find((station) => station.id === id)?.zone ?? 'entrance';
}

export interface Progress {
  isDone(id: StationId): boolean;
  complete(id: StationId): void;
  totals(): { done: number; total: number };
  zoneTotals(zone: ZoneId): { done: number; total: number };
  /** A zone opens when every stop of the previous zone is done (the first zone is always open). */
  isZoneUnlocked(zone: ZoneId): boolean;
  /** First unfinished stop of the zone before `zone`, or null when nothing blocks it. */
  blockingStop(zone: ZoneId): StationId | null;
  /** Required (not stubbed) stops of `zone` still to do, in park order. */
  pendingIn(zone: ZoneId): StationId[];
  /** Required (not stubbed) stops of `zone` that are still to do, in park order. */
  pendingIn(zone: ZoneId): StationId[];
  onChange(listener: () => void): () => void;
}

const DONE_KEY = 'done';

function load(): Set<StationId> {
  try {
    const parsed: unknown = JSON.parse(readStorage(DONE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    const known = new Set<string>(STATIONS.map((station) => station.id));
    return new Set(parsed.filter((id): id is StationId => typeof id === 'string' && known.has(id)));
  } catch {
    return new Set();
  }
}

export function createProgress(world: WorldApi): Progress {
  const done = load();
  const listeners = new Set<() => void>();

  const zoneTotals: Progress['zoneTotals'] = (zone) => {
    const stops = STATIONS.filter((station) => station.zone === zone && !STUBBED.has(station.id));
    return { done: stops.filter((station) => done.has(station.id)).length, total: stops.length };
  };

  const pendingIn = (zone: ZoneId): StationId[] =>
    STATIONS.filter((s) => s.zone === zone && !STUBBED.has(s.id) && !done.has(s.id)).map(
      (s) => s.id
    );

  const blockingStop = (zone: ZoneId): StationId | null => {
    const previous = ZONES[ZONES.indexOf(zone) - 1];
    if (previous === undefined) return null;
    return pendingIn(previous)[0] ?? null;
  };

  // Restore barriers opened in a previous visit.
  for (const zone of ZONES) {
    const { done: count, total } = zoneTotals(zone);
    if (count === total) world.setZoneOpen(zone, true);
  }

  return {
    isDone: (id) => done.has(id),
    isZoneUnlocked: (zone) => blockingStop(zone) === null,
    blockingStop,
    pendingIn,
    complete(id) {
      if (done.has(id)) return;
      done.add(id);
      writeStorage(DONE_KEY, JSON.stringify([...done]));
      const zone = zoneOf(id);
      const { done: count, total } = zoneTotals(zone);
      if (count === total) world.setZoneOpen(zone, true);
      for (const listener of listeners) listener();
    },
    totals: () => ({
      done: [...done].filter((id) => !STUBBED.has(id)).length,
      total: STATIONS.length - STUBBED.size,
    }),
    zoneTotals,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
