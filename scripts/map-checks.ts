// Map checks: spawn distance, spawns hidden from each other, firing spots, and that every
// spawn, firing spot and high spot can be reached on foot (walking, stepping, jumping up
// onto ledges, dropping down and jumping short gaps) from both spawns. Run by
// scripts/check-maps.ts and tests/maps.test.ts.
import { PLAYER } from '../src/shared/constants';
import type { MapId, Vec3 } from '../src/shared/types';
import { getMap } from '../src/maps';
import { plantSight, type MapDef } from '../src/maps/types';
import { initPhysics, PhysicsWorld } from '../src/sim/physics';
import { raySphere } from '../src/sim/ballistics';

interface Node { x: number; y: number; z: number; ny: number; ix: number; iz: number; }

export interface MapReport {
  id: MapId;
  errors: string[];
  notes: string[];
}

const CELL = 1;

function sightBlocked(physics: PhysicsWorld, map: MapDef, a: Vec3, b: Vec3) {
  if (!physics.clear(a, b)) return 'solid';
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const length = Math.hypot(d.x, d.y, d.z);
  const u = { x: d.x / length, y: d.y / length, z: d.z / length };
  for (const p of map.plants) {
    const s = plantSight(p);
    const t = raySphere(a, u, s.c, s.r);
    if (t >= 0 && t <= length) return 'plants';
  }
  return null;
}

export function checkMap(map: MapDef): MapReport {
  const physics = new PhysicsWorld(map);
  const errors: string[] = [];
  const notes: string[] = [];
  const eye = (p: Vec3) => ({ x: p.x, y: p.y + PLAYER.eyeStand, z: p.z });

  // Size.
  if (map.width < 140 || map.width > 180 || map.depth < 100 || map.depth > 140) errors.push(`size ${map.width}×${map.depth} is not about 160×120`);

  // Spawns.
  const [a, b] = map.spawns;
  const spacing = Math.hypot(a.x - b.x, a.z - b.z);
  notes.push(`spawns ${spacing.toFixed(1)} m apart`);
  if (spacing < 60 || spacing > 150) errors.push(`spawns are ${spacing.toFixed(1)} m apart (need 60–150)`);
  const blocked = sightBlocked(physics, map, eye(a), eye(b));
  if (!blocked) errors.push('spawns can see each other');
  else notes.push(`spawn sightline blocked by ${blocked}`);
  // Also from a crouch and a step either side, so the blocker is not razor thin.
  for (const off of [-1, 1]) {
    const pa = { ...a, x: a.x + off, z: a.z + off }, pb = { ...b, x: b.x - off, z: b.z - off };
    if (!sightBlocked(physics, map, eye(pa), eye(pb))) errors.push(`spawns see each other one step aside (${off})`);
  }

  const standable = (p: Vec3) => {
    const s = physics.surfaces(p.x, p.z, p.y + 1.5, p.y - 1.5).find(s => Math.abs(s.y - p.y) < 0.45);
    return !!s && physics.fits({ x: p.x, y: s.y + 0.02, z: p.z });
  };
  map.spawns.forEach((s, i) => { if (!standable(s)) errors.push(`spawn ${i} is not on open ground`); });

  // Firing spots.
  for (const side of [0, 1] as const) {
    const n = map.firing.filter(f => f.side === side).length;
    if (n < 8) errors.push(`side ${side} has ${n} firing spots (need 8)`);
  }
  for (const f of map.firing) if (!standable(f)) errors.push(`firing spot "${f.label}" (${f.x}, ${f.y}, ${f.z}) is not standable`);
  for (const h of map.high) if (!standable(h)) errors.push(`high spot "${h.label}" is not standable`);

  // Walkable surfaces on a grid.
  const nodes: Node[] = [];
  const columns = new Map<string, number[]>();
  const hw = map.width / 2 + 2, hd = map.depth / 2 + 2;
  let top = 0;
  for (const s of map.solids) top = Math.max(top, s.y + s.h + 2);
  for (let x = -hw; x <= hw; x += CELL) for (let z = -hd; z <= hd; z += CELL) {
    const ix = Math.round(x / CELL), iz = Math.round(z / CELL);
    const list: number[] = [];
    for (const s of physics.surfaces(x, z, top + 5, map.killY)) {
      const p = { x, y: s.y + PLAYER.radius * (1 / s.ny - 1) + 0.03, z };
      if (s.y < map.killY || !physics.fits(p)) continue;
      list.push(nodes.length);
      nodes.push({ x, y: s.y, z, ny: s.ny, ix, iz });
    }
    columns.set(ix + ',' + iz, list);
  }
  notes.push(`${nodes.length} walkable cells`);
  const at = (ix: number, iz: number) => columns.get(ix + ',' + iz) ?? [];
  // Clear line between two columns at absolute heights.
  const line = (p: Node, hp: number, q: Node, hq: number) => physics.clear({ x: p.x, y: hp, z: p.z }, { x: q.x, y: hq, z: q.z });

  const reach = (start: Vec3) => {
    const startCol = at(Math.round(start.x / CELL), Math.round(start.z / CELL));
    const first = startCol.map(i => nodes[i]).sort((p, q) => Math.abs(p.y - start.y) - Math.abs(q.y - start.y))[0];
    const seen = new Uint8Array(nodes.length);
    if (!first) return seen;
    const queue = [nodes.indexOf(first)];
    seen[queue[0]] = 1;
    while (queue.length) {
      const i = queue.pop()!;
      const n = nodes[i];
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        if (!dx && !dz) continue;
        const far = Math.max(Math.abs(dx), Math.abs(dz)) > 1;
        if (far && dx && dz && Math.abs(dx) !== Math.abs(dz)) continue;
        for (const j of at(n.ix + dx, n.iz + dz)) {
          if (seen[j]) continue;
          const m = nodes[j];
          const dy = m.y - n.y;
          let ok = false;
          const slope = n.ny < 0.995 || m.ny < 0.995;
          if (!far) {
            if (Math.abs(dy) <= (slope ? 1.05 : 0.45)) {
              ok = line(n, n.y + 0.6, m, m.y + 0.6) && line(n, n.y + 1.3, m, m.y + 1.3);
            } else if (dy > 0 && dy <= 1.15) {
              // Jump up onto a ledge.
              ok = line(n, n.y + 0.6, n, n.y + 2.9) && line(n, n.y + 2.2, m, m.y + 1.0);
            } else if (dy < 0) {
              // Walk off and drop.
              ok = line(n, n.y + 0.6, m, n.y + 0.6) && line(m, n.y + 0.6, m, m.y + 0.6);
            }
          } else if (dy <= 0.3 && dy >= -4) {
            // Jumping a gap: nothing to stand on in between at this height, clear in the air.
            const steps = Math.max(Math.abs(dx), Math.abs(dz));
            let gap = true;
            for (let k = 1; k < steps && gap; k++) {
              const mid = at(n.ix + Math.round((dx * k) / steps), n.iz + Math.round((dz * k) / steps));
              if (mid.some(q => nodes[q].y > n.y - 1.5)) gap = false;
            }
            ok = gap && line(n, n.y + 1.0, m, n.y + 1.0) && line(n, n.y + 1.8, m, n.y + 1.8);
          }
          if (ok) { seen[j] = 1; queue.push(j); }
        }
      }
    }
    return seen;
  };

  const reached = (seen: Uint8Array, p: Vec3) => at(Math.round(p.x / CELL), Math.round(p.z / CELL))
    .some(i => seen[i] && Math.abs(nodes[i].y - p.y) < 0.6);
  for (const s of [0, 1] as const) {
    const seen = reach(map.spawns[s]);
    if (!reached(seen, map.spawns[1 - s])) errors.push(`spawn ${s} cannot reach spawn ${1 - s}`);
    for (const f of map.firing) if (!reached(seen, f)) errors.push(`spawn ${s} cannot reach firing spot "${f.label}"`);
    for (const h of map.high) if (!reached(seen, h)) errors.push(`spawn ${s} cannot reach high spot "${h.label}"`);
    let count = 0;
    for (let i = 0; i < seen.length; i++) count += seen[i];
    notes.push(`spawn ${s} reaches ${count} cells`);
  }
  physics.free();
  return { id: map.id, errors, notes };
}

export async function checkAll(ids: MapId[] = ['skyscrapers', 'jungle', 'desert']) {
  await initPhysics();
  return ids.map(id => checkMap(getMap(id)));
}
