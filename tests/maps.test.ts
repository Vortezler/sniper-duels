import { describe, expect, it } from 'vitest';
import { checkAll } from '../scripts/map-checks';
import { getMap } from '../src/maps';
import { initPhysics, PhysicsWorld } from '../src/sim/physics';
import { span } from '../src/maps/kit';
import { MAP_ROTATION } from '../src/shared/types';

describe('maps', () => {
  it('pass the map checks (spawns, sightlines, firing spots, reachability)', async () => {
    for (const r of await checkAll()) expect(r.errors, r.id).toEqual([]);
  }, 60_000);

  it('are the same on both sides', () => {
    for (const id of MAP_ROTATION) {
      const m = getMap(id);
      const a = m.spawns[0], b = m.spawns[1];
      expect([b.x, b.y, b.z], id).toEqual([-a.x, a.y, -a.z]);
      expect(m.firing.filter(f => f.side === 0).length).toBe(m.firing.filter(f => f.side === 1).length);
    }
  });

  it('meets a sloped walkway flush with the tops it joins', async () => {
    await initPhysics();
    const a = { x: 0, z: 0, w: 10, d: 10, h: 10 }, b = { x: 20, z: 0, w: 10, d: 10, h: 14 };
    const plank = span(a, 0, 0, b, 20, 0);
    const world = new PhysicsWorld({ ...getMap('range'), solids: [plank] });
    const near = world.surfaces(5.05, 0, 30, 0)[0], far = world.surfaces(14.95, 0, 30, 0)[0];
    expect(near.y).toBeCloseTo(10, 1);
    expect(far.y).toBeCloseTo(14, 1);
    world.free();
  });
});
