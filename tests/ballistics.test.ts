import { describe, expect, it } from 'vitest';
import { DT, RIFLE } from '../src/shared/constants';
import {
  aimDir, hitboxes, holdAngle, levelShot, scale, segmentHit, spreadAim, spreadFor, stepBullet, v3,
} from '../src/sim/ballistics';

/** Flies a level shot tick by tick until it covers `distance` horizontally. */
function fly(distance: number, pitch = 0) {
  let pos = v3(0, 0, 0);
  let vel = scale(aimDir(0, pitch), RIFLE.muzzleVelocity);
  let t = 0;
  for (;;) {
    const next = stepBullet(pos, vel, DT);
    if (-next.pos.z >= distance) {
      const f = (distance + pos.z) / (pos.z - next.pos.z);
      return { time: t + f * DT, y: pos.y + (next.pos.y - pos.y) * f };
    }
    pos = next.pos;
    vel = next.vel;
    t += DT;
  }
}

describe('ballistics', () => {
  it.each([
    [100, 0.125, 0.3906],
    [150, 0.1875, 0.8789],
    [200, 0.25, 1.5625],
  ])('drops and travels as expected at %i m', (distance, time, drop) => {
    const analytic = levelShot(distance);
    expect(analytic.time).toBeCloseTo(time, 3);
    expect(analytic.drop).toBeCloseTo(drop, 2);
    const simulated = fly(distance);
    expect(simulated.time).toBeCloseTo(analytic.time, 4);
    // Ticked flight follows the parabola within a few millimetres (linear interpolation in a tick).
    expect(-simulated.y).toBeCloseTo(analytic.drop, 2);
  });

  it.each([50, 100, 150])('drop mark hold at %i m lands on a target at the same height', distance => {
    const hit = fly(distance, holdAngle(distance));
    expect(Math.abs(hit.y)).toBeLessThan(0.02);
  });

  it('cannot tunnel through a head between ticks', () => {
    // One tick of flight is 4.7 m; the head is 0.3 m across, in the middle of the segment.
    const step = RIFLE.muzzleVelocity * DT;
    expect(step).toBeGreaterThan(4);
    const pose = { x: 0, y: 0, z: -2.3, yaw: 0, pitch: 0, crouch: false };
    const head = hitboxes(pose)[0];
    expect(head.group).toBe('head');
    const y = head.kind === 'sphere' ? head.c.y : 0;
    const hit = segmentHit(v3(0, y, 0), v3(0, y, -step), hitboxes(pose));
    expect(hit?.group).toBe('head');
  });

  it('misses a head passing just over it', () => {
    const pose = { x: 0, y: 0, z: -2.3, yaw: 0, pitch: 0, crouch: false };
    const hit = segmentHit(v3(0, 1.82, 0), v3(0, 1.82, -5), hitboxes(pose));
    expect(hit).toBeNull();
  });

  it('limbs count as body', () => {
    const pose = { x: 0, y: 0, z: -3, yaw: 0, pitch: 0, crouch: false };
    const leg = segmentHit(v3(0.11, 0.5, 0), v3(0.11, 0.5, -6), hitboxes(pose));
    expect(leg).toMatchObject({ group: 'body', part: 'legR' });
  });

  it('crouching lowers the head', () => {
    const stand = hitboxes({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: false })[0];
    const crouch = hitboxes({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: true })[0];
    if (stand.kind !== 'sphere' || crouch.kind !== 'sphere') throw new Error('head is a sphere');
    expect(crouch.c.y).toBeLessThan(stand.c.y - 0.3);
  });

  it('scoped and still is exact; hip, moving and airborne spread', () => {
    expect(spreadFor(1, 0, true)).toBe(0);
    expect(spreadFor(2, 0.2, true)).toBe(0);
    expect(spreadFor(0, 0, true)).toBeCloseTo(RIFLE.hipSpread);
    expect(spreadFor(1, 5, true)).toBeGreaterThan(0);
    expect(spreadFor(1, 0, false)).toBeGreaterThan(spreadFor(1, 5, true));
    expect(spreadAim(0.3, 0.1, 0, 1, 0, 1)).toEqual({ yaw: 0.3, pitch: 0.1 });
    const a = spreadAim(0, 0, RIFLE.hipSpread, 42, 1, 3);
    const b = spreadAim(0, 0, RIFLE.hipSpread, 42, 1, 3);
    expect(a).toEqual(b);
    expect(Math.hypot(a.yaw, a.pitch)).toBeLessThanOrEqual(RIFLE.hipSpread + 1e-9);
  });
});
