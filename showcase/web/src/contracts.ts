/**
 * Contract between the 3D world (src/world/**) and the HTML overlay (src/ui/**).
 * Both sides depend only on this file, so they can evolve independently.
 */

export type Locale = 'en' | 'pt-BR';

export type ZoneId =
  'entrance' | 'foundations' | 'speed' | 'identity' | 'async' | 'quality' | 'operations';

export type StationId =
  | 'main-gate'
  | 'ticket-booth'
  | 'park-map'
  | 'lockers'
  | 'locker-keys'
  | 'popcorn'
  | 'turnstile'
  | 'wristband'
  | 'roller-coaster'
  | 'ferris-wheel'
  | 'log-flume'
  | 'safety-inspection'
  | 'high-striker'
  | 'container-dock'
  | 'control-tower'
  | 'hall-of-fame';

export interface StationDefinition {
  id: StationId;
  zone: ZoneId;
  /** 0..1 position along the road spline where the station sits. */
  roadT: number;
  /** Which side of the road the booth is built on. */
  side: 'left' | 'right';
}

/** Events the world emits for the UI. */
export interface WorldEvents {
  /** The car entered (id) or left (null) the interaction radius of a station. */
  nearStation: (id: StationId | null) => void;
  /** Car speed in m/s, for HUD and audio. */
  speed: (metersPerSecond: number) => void;
}

/** Commands the UI can send to the world. */
export interface WorldApi {
  on<K extends keyof WorldEvents>(event: K, listener: WorldEvents[K]): () => void;
  setCarColor(hex: string): void;
  /** Pause car input while a station panel is open (the scene keeps rendering). */
  setInputEnabled(enabled: boolean): void;
  /** Open (true) or close (false) the barrier at the end of a zone. */
  setZoneOpen(zone: ZoneId, open: boolean): void;
  /** Trigger the station's 3D "activity" animation (e.g. coaster ride, popcorn popping). */
  playStationAnimation(id: StationId, name: string): void;
  dispose(): void;
}
