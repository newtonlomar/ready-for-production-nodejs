import { describe, expect, it } from '@jest/globals';
import { DEAD_ZONE, angleDelta, stickMagnitude, stickToDrive } from './stick-math.js';

describe('stickMagnitude', () => {
  it('ignores the dead zone and reaches 1 at full deflection', () => {
    expect(stickMagnitude(DEAD_ZONE * 0.9, 0)).toBe(0);
    expect(stickMagnitude(1, 0)).toBeCloseTo(1);
    expect(stickMagnitude(0.8, 0.8)).toBe(1);
    expect(stickMagnitude(0.56, 0)).toBeCloseTo((0.56 - DEAD_ZONE) / (1 - DEAD_ZONE));
  });
});

describe('angleDelta', () => {
  it('returns the shortest signed angle', () => {
    expect(angleDelta(0.1, -0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
  });
});

describe('stickToDrive (camera yaw 0 means screen-up is +Z)', () => {
  it('does nothing inside the dead zone', () => {
    const c = stickToDrive(0.05, 0.05, 0, 0);
    expect(c).toEqual({ throttle: 0, steer: 0, speedCap: 1 });
  });

  it('drives straight ahead at full power when the stick points where the car faces', () => {
    const c = stickToDrive(0, 1, 0, 0);
    expect(c.throttle).toBeCloseTo(1);
    expect(c.steer).toBeCloseTo(0);
    expect(c.speedCap).toBeCloseTo(1);
  });

  it('scales throttle and speed cap with the stick magnitude', () => {
    const half = stickToDrive(0, 0.5, 0, 0);
    const full = stickToDrive(0, 1, 0, 0);
    expect(half.throttle).toBeGreaterThan(0);
    expect(half.throttle).toBeLessThan(full.throttle);
    expect(half.speedCap).toBeLessThan(full.speedCap);
  });

  it('steers right (negative) when the stick points to screen-right', () => {
    const c = stickToDrive(1, 0, 0, 0);
    expect(c.steer).toBe(-1);
    expect(c.throttle).toBeGreaterThan(0);
  });

  it('steers left (positive) when the stick points to screen-left', () => {
    expect(stickToDrive(-1, 0, 0, 0).steer).toBe(1);
  });

  it('is relative to the camera yaw, not to the world axes', () => {
    // Camera looks along +X (yaw PI/2) and the car faces +X: stick up is "straight on".
    const c = stickToDrive(0, 1, Math.PI / 2, Math.PI / 2);
    expect(c.steer).toBeCloseTo(0);
    expect(c.throttle).toBeCloseTo(1);
  });

  it('reverses in a straight line when pulled down while facing up', () => {
    const c = stickToDrive(0, -1, 0, 0);
    expect(c.throttle).toBeLessThan(-0.9);
    expect(c.steer).toBe(0);
  });

  it('keeps creeping forward while turning on the spot (sideways-back pull)', () => {
    const c = stickToDrive(0.9, -0.5, 0, 0); // ~120 degrees off
    expect(c.throttle).toBeGreaterThan(0);
    expect(c.throttle).toBeLessThan(0.7);
    expect(Math.abs(c.steer)).toBe(1);
  });

  it('is continuous around the reverse boundary side to side', () => {
    const a = stickToDrive(-0.05, -1, 0, 0);
    const b = stickToDrive(0.05, -1, 0, 0);
    expect(a.throttle).toBeLessThan(0);
    expect(b.throttle).toBeLessThan(0);
  });
});
