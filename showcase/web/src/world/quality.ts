/**
 * Performance tiers. A tier is picked at start from cheap heuristics (or `?quality=low|high`), downgraded when the
 * measured frame rate is poor in the first seconds, and upgraded again only if the frame rate is high for long.
 */

export type Tier = 'low' | 'high';

export interface TierSettings {
  /** Upper bound for the renderer pixel ratio. */
  pixelRatioCap: number;
  /** Shadow map edge in texels. */
  shadowMapSize: number;
  /** Only the car and the large rides cast shadows. */
  selectiveShadows: boolean;
  /** Fraction (0..1) of the instanced flowers and balloons that are drawn. */
  decor: number;
  /** Largest confetti burst. */
  confettiMax: number;
}

export const TIERS: Record<Tier, TierSettings> = {
  high: {
    pixelRatioCap: 1.75,
    shadowMapSize: 2048,
    selectiveShadows: false,
    decor: 1,
    confettiMax: 54,
  },
  low: {
    pixelRatioCap: 1.25,
    shadowMapSize: 1024,
    selectiveShadows: true,
    decor: 0.45,
    confettiMax: 36,
  },
};

/** Pure heuristic for the first guess (exported for tests). */
export function guessTier(input: {
  coarsePointer: boolean;
  shortSide: number;
  cores: number | undefined;
  override: string | null;
}): Tier {
  if (input.override === 'low' || input.override === 'high') return input.override;
  if (input.coarsePointer && input.shortSide <= 500) return 'low';
  if (input.cores !== undefined && input.cores <= 4) return 'low';
  return 'high';
}

export function detectTier(params: URLSearchParams): Tier {
  return guessTier({
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    shortSide: Math.min(window.innerWidth, window.innerHeight),
    cores: navigator.hardwareConcurrency,
    override: params.get('quality'),
  });
}

const WINDOW_MS = 1000;
const WARMUP_MS = 600; // shader compilation and first uploads are not representative
const DECIDE_AFTER_MS = 3000;
const LOW_FPS = 40;
const HIGH_FPS = 55;
const UPGRADE_WINDOWS = 6;

/** Watches frame times and asks for a tier change through `onChange`. */
export class QualityGovernor {
  fps = 60;
  private started = -1;
  private since = 0;
  private frames = 0;
  private goodWindows = 0;
  private badWindows = 0;
  private decided = false;
  private upgraded = false;
  private locked: boolean;

  constructor(
    public tier: Tier,
    forced: boolean,
    private readonly onChange: (tier: Tier) => void
  ) {
    this.locked = forced;
  }

  /** Call once per rendered frame with the rAF timestamp. */
  tick(now: number): void {
    if (this.started < 0) {
      this.started = this.since = now;
      return;
    }
    if (now - this.started < WARMUP_MS) {
      this.since = now;
      this.frames = 0;
      return;
    }
    this.frames++;
    const span = now - this.since;
    if (span < WINDOW_MS) return;
    const fps = (this.frames * 1000) / span;
    this.frames = 0;
    this.since = now;
    // A background tab or a long stall is not a performance signal.
    if (span > WINDOW_MS * 2.5) return;
    this.fps = fps;
    if (this.locked) return;

    if (this.tier === 'high') {
      if (!this.decided && now - this.started >= DECIDE_AFTER_MS) {
        this.decided = true;
        if (fps < LOW_FPS) this.set('low');
      } else if (this.upgraded) {
        this.badWindows = fps < LOW_FPS ? this.badWindows + 1 : 0;
        if (this.badWindows >= 2) {
          this.locked = true; // it did not hold: stay low for good
          this.set('low');
        }
      }
      return;
    }
    this.decided = true;
    this.goodWindows = fps > HIGH_FPS ? this.goodWindows + 1 : 0;
    if (this.goodWindows >= UPGRADE_WINDOWS && !this.upgraded) {
      this.upgraded = true;
      this.badWindows = 0;
      this.set('high');
    }
  }

  private set(tier: Tier): void {
    this.tier = tier;
    this.goodWindows = 0;
    this.onChange(tier);
  }
}
