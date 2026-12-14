// Random spawns. Each map's pool is its two original spawns and its firing spots (all checked
// by the map checks), plus floor found a few metres around each of them, so there is room
// for many players. Every round the host draws a fresh set: spread out, and where possible
// out of sight of each other at the moment the round goes live.
import type { Vec3 } from '../shared/types';
import type { MapDef, Spawn } from '../maps/types';
import type { PhysicsWorld } from './physics';

const pools = new WeakMap<PhysicsWorld, Spawn[]>();
const EYE = 1.6;

/** Faces the middle of the map, where the action is. */
const yawTowardsMiddle = (p: Vec3) => Math.atan2(-p.x, p.z);

/** Floor here, at about this height, with room to stand and floor around (not a ledge). */
function standable(physics: PhysicsWorld, map: MapDef, x: number, z: number, near: number): Vec3 | null {
  const floor = physics.surfaces(x, z, near + 1.2, near - 1.2).find(s => s.ny > 0.9);
  if (!floor || floor.y < map.killY + 2) return null;
  const p = { x, y: floor.y + 0.02, z };
  if (!physics.fits(p)) return null;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const around = physics.surfaces(x + Math.cos(a) * 0.9, z + Math.sin(a) * 0.9, floor.y + 0.5, floor.y - 0.6);
    if (!around.length) return null;
  }
  return p;
}

export function spawnPool(physics: PhysicsWorld, map: MapDef): Spawn[] {
  const cached = pools.get(physics);
  if (cached) return cached;
  const base = [...map.spawns, ...map.firing].map(s => standable(physics, map, s.x, s.z, s.y)).filter((s): s is Vec3 => !!s);
  const out: Vec3[] = [];
  const add = (p: Vec3) => {
    if (out.every(q => Math.hypot(q.x - p.x, q.z - p.z) > 3 || Math.abs(q.y - p.y) > 2.5)) out.push(p);
  };
  base.forEach(add);
  // Neighbours: floor 4 and 8 m out in eight directions, reachable in a straight walk.
  for (const b of base) {
    for (const r of [4, 8]) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + r * 0.1;
        const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
        if (Math.abs(x) > map.width / 2 - 2 || Math.abs(z) > map.depth / 2 - 2) continue;
        const p = standable(physics, map, x, z, b.y);
        if (!p || Math.abs(p.y - b.y) > 0.5) continue;
        const knee = 0.6;
        if (!physics.clear({ x: b.x, y: b.y + knee, z: b.z }, { x: p.x, y: p.y + knee, z: p.z })) continue;
        add(p);
      }
    }
  }
  const pool = out.map(p => ({ ...p, yaw: yawTowardsMiddle(p) }));
  pools.set(physics, pool);
  return pool;
}

/** Spawns for `count` players this round, spread out and out of each other's sight where possible. */
export function pickSpawns(physics: PhysicsWorld, map: MapDef, count: number, random = Math.random): Spawn[] {
  const pool = spawnPool(physics, map);
  const chosen: Spawn[] = [];
  const eye = (p: Vec3) => ({ x: p.x, y: p.y + EYE, z: p.z });
  const left = pool.slice();
  while (chosen.length < count && left.length) {
    let pick = 0;
    if (chosen.length) {
      // Best few by distance to the nearest chosen spawn (with a little luck), then the
      // first of those nobody chosen can see.
      const scored = left.map((p, i) => {
        const nearest = Math.min(...chosen.map(q => Math.hypot(p.x - q.x, p.z - q.z, (p.y - q.y) * 0.5)));
        return { i, score: Math.min(nearest, 70) + random() * 12 };
      }).sort((a, b) => b.score - a.score).slice(0, 6);
      const hidden = scored.find(s => chosen.every(q => !physics.clear(eye(left[s.i]), eye(q))));
      pick = (hidden ?? scored[0]).i;
    } else pick = Math.floor(random() * left.length);
    chosen.push(left[pick]);
    left.splice(pick, 1);
  }
  // More players than spots: reuse spots with a small offset.
  for (let k = 0; chosen.length < count; k++) {
    const s = pool[k % pool.length];
    const a = random() * Math.PI * 2;
    chosen.push({ ...s, x: s.x + Math.cos(a) * 1.2, z: s.z + Math.sin(a) * 1.2 });
  }
  // Shuffle so the same slot does not always get the first draw.
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen;
}
