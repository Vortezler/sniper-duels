// Walking graph for the bot: standable spots on a 1 m grid, joined where a player can walk,
// step, jump up a ledge or drop down (the same rules as scripts/map-checks.ts, without gap
// jumps). Columns and links are worked out the first time a search touches them and kept,
// so a map costs nothing until the bot plans a route on it.
import { PLAYER } from '../shared/constants';
import type { Vec3 } from '../shared/types';
import type { MapDef } from '../maps/types';
import type { PhysicsWorld } from './physics';

export interface NavNode {
  id: number;
  x: number;
  y: number;
  z: number;
  ix: number;
  iz: number;
  /** Surface normal's up component (1 = flat). */
  ny: number;
  /** Next to a drop into the kill zone (roof edges, planks): the bot steers carefully here. */
  edge?: boolean;
  /** Directions (of 8) with no floor half a metre away, worked out with the links. */
  open?: number;
}

export interface NavLink {
  to: number;
  cost: number;
  /** The move needs a jump (up a ledge). */
  jump: boolean;
}

const CELL = 1;

export class NavGraph {
  readonly nodes: NavNode[] = [];
  private columns = new Map<number, number[]>();
  private links = new Map<number, NavLink[]>();
  private top: number;
  private warmColumn = 0;
  /** Sharing between bots: one warm-up slice and a few route searches per tick in total. */
  private budgetTick = -1;
  private routesLeft = 0;
  private warmedTick = -1;
  private warmNode = 0;

  constructor(private physics: PhysicsWorld, private map: MapDef) {
    let top = 0;
    for (const s of map.solids) if (s.mat !== 'invisible') top = Math.max(top, s.y + s.h + 2);
    this.top = top + 5;
  }

  private key(ix: number, iz: number) {
    return (ix + 1000) * 4000 + (iz + 1000);
  }

  /** Standable spots in one grid column, built on first use. */
  column(ix: number, iz: number): number[] {
    const k = this.key(ix, iz);
    let list = this.columns.get(k);
    if (list) return list;
    list = [];
    const x = ix * CELL, z = iz * CELL;
    if (Math.abs(x) <= this.map.width / 2 + 1 && Math.abs(z) <= this.map.depth / 2 + 1) {
      for (const s of this.physics.surfaces(x, z, this.top, this.map.killY)) {
        if (s.y < this.map.killY) continue;
        if (!this.physics.fits({ x, y: s.y + PLAYER.radius * (1 / s.ny - 1) + 0.03, z })) continue;
        const node: NavNode = { id: this.nodes.length, x, y: s.y, z, ix, iz, ny: s.ny };
        this.nodes.push(node);
        list.push(node.id);
      }
    }
    this.columns.set(k, list);
    return list;
  }

  /**
   * Does a slice of the graph-building ahead of time (columns first, then links), so route
   * searches later find most of it ready. Returns true when everything is built.
   */
  warm(budget: number) {
    const w = Math.ceil(this.map.width / 2 / CELL) + 1, d = Math.ceil(this.map.depth / 2 / CELL) + 1;
    const columns = (2 * w + 1) * (2 * d + 1);
    while (budget > 0 && this.warmColumn < columns) {
      const i = this.warmColumn++;
      this.column((i % (2 * w + 1)) - w, Math.floor(i / (2 * w + 1)) - d);
      budget -= 1;
    }
    while (budget > 0 && this.warmNode < this.nodes.length) {
      this.neighbours(this.warmNode++);
      budget -= 6;
    }
    return this.warmColumn >= columns && this.warmNode >= this.nodes.length;
  }

  /** True if a route search may run this tick (at most `max` per tick across all bots). */
  allowRoute(tick: number, max = 2) {
    if (tick !== this.budgetTick) { this.budgetTick = tick; this.routesLeft = max; }
    if (this.routesLeft <= 0) return false;
    this.routesLeft--;
    return true;
  }

  /** One warm-up slice per tick, whoever asks first. */
  warmOnce(tick: number, budget: number) {
    if (tick === this.warmedTick) return;
    this.warmedTick = tick;
    this.warm(budget);
  }

  /** The spot nearest to a position (same column or a neighbour), or null. */
  nearest(p: Vec3): NavNode | null {
    const cx = Math.round(p.x / CELL), cz = Math.round(p.z / CELL);
    let best: NavNode | null = null, bestD = Infinity;
    for (let r = 0; r <= 2 && !best; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (const id of this.column(cx + dx, cz + dz)) {
          const n = this.nodes[id];
          const dy = n.y - p.y;
          if (dy > 0.8 || dy < -2.5) continue;
          const d = Math.hypot(n.x - p.x, n.z - p.z) + Math.abs(dy) * 2;
          if (d < bestD) { bestD = d; best = n; }
        }
      }
    }
    return best;
  }

  private clearLine(a: NavNode, ha: number, b: NavNode, hb: number) {
    return this.physics.clear({ x: a.x, y: ha, z: a.z }, { x: b.x, y: hb, z: b.z });
  }

  /** Where one can go from a spot in one step, built on first use. */
  neighbours(id: number): NavLink[] {
    const cached = this.links.get(id);
    if (cached) return cached;
    const n = this.nodes[id];
    const out: NavLink[] = [];
    let edge = false;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const col = this.column(n.ix + dx, n.iz + dz);
      if (!col.length) edge = true;
      for (const j of col) {
        const m = this.nodes[j];
        const dy = m.y - n.y;
        const slope = n.ny < 0.995 || m.ny < 0.995;
        const flat = dx && dz ? Math.SQRT2 : 1;
        let ok = false, jump = false;
        if (Math.abs(dy) <= (slope ? 1.05 : 0.45)) {
          ok = this.clearLine(n, n.y + 0.6, m, m.y + 0.6) && this.clearLine(n, n.y + 1.3, m, m.y + 1.3);
          // More than a step only counts on a real ramp: floor all the way at the in-between height.
          if (ok && Math.abs(dy) > 0.45) ok = [0.25, 0.5, 0.75].every(t => this.floorAt(n.x + (m.x - n.x) * t, n.z + (m.z - n.z) * t, n.y + dy * t));
          // Diagonal moves must not cut a corner.
          if (ok && dx && dz) ok = this.column(n.ix + dx, n.iz).some(q => Math.abs(this.nodes[q].y - n.y) < 1.1)
            && this.column(n.ix, n.iz + dz).some(q => Math.abs(this.nodes[q].y - n.y) < 1.1);
        } else if (dy > 0 && dy <= 1.1 && !(dx && dz)) {
          ok = this.clearLine(n, n.y + 0.6, n, n.y + 2.9) && this.clearLine(n, n.y + 2.2, m, m.y + 1.0);
          jump = true;
        } else if (dy < 0 && dy > -8 && !(dx && dz)) {
          ok = this.clearLine(n, n.y + 0.6, m, n.y + 0.6) && this.clearLine(m, n.y + 0.6, m, m.y + 0.6);
        }
        if (ok) out.push({ to: j, cost: flat + (jump ? 1.5 : 0) + Math.max(0, -dy) * 0.3, jump });
      }
    }
    n.edge = edge;
    n.open = edge ? this.support(n.x, n.y, n.z).open : 0;
    // Prefer spots with floor all round (the middle of a plank, not its side).
    for (const link of out) link.cost += (this.nodes[link.to].edge ? 0.6 : 0);
    this.links.set(id, out);
    return out;
  }

  /**
   * Shortest walking route between two spots (A*), or null. Gives up after `budget`
   * expansions, or after working out `builds` spots' links that were not ready (each costs
   * physics queries, so a search through unwarmed ground cannot stall a tick; what it built
   * stays, so a later try gets further).
   */
  route(from: NavNode, to: NavNode, budget = 30000, builds = 400): NavNode[] | null {
    const g = new Map<number, number>([[from.id, 0]]);
    const came = new Map<number, number>();
    const h = (n: NavNode) => Math.hypot(n.x - to.x, n.z - to.z) + Math.abs(n.y - to.y) * 0.5;
    const open = new Heap();
    open.push(from.id, h(from));
    const closed = new Set<number>();
    let expanded = 0;
    while (open.size && expanded++ < budget) {
      const id = open.pop();
      if (id === to.id) {
        const path = [this.nodes[id]];
        for (let c = came.get(id); c !== undefined; c = came.get(c)) path.push(this.nodes[c]);
        return path.reverse();
      }
      if (closed.has(id)) continue;
      closed.add(id);
      const base = g.get(id)!;
      if (!this.links.has(id) && builds-- <= 0) return null;
      for (const link of this.neighbours(id)) {
        if (closed.has(link.to)) continue;
        const cost = base + link.cost;
        if (cost < (g.get(link.to) ?? Infinity)) {
          g.set(link.to, cost);
          came.set(link.to, id);
          open.push(link.to, cost + h(this.nodes[link.to]));
        }
      }
    }
    return null;
  }

  /**
   * Floor around a point: how many of 8 directions half a metre out have no floor near this
   * height, and a unit-ish push away from them (zero when supported all round).
   */
  support(x: number, y: number, z: number, r = 0.5) {
    let px = 0, pz = 0, open = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4, dx = Math.cos(a), dz = Math.sin(a);
      const floor = this.physics.surfaces(x + dx * r, z + dz * r, y + 0.8, y - 1.2).length > 0;
      if (!floor) { open++; px -= dx; pz -= dz; }
    }
    const l = Math.hypot(px, pz);
    return { open, x: l ? px / l : 0, z: l ? pz / l : 0 };
  }

  /** Whether there is floor within a quarter metre of this height here. */
  private floorAt(x: number, z: number, y: number) {
    return this.physics.surfaces(x, z, y + 0.25, y - 0.25).length > 0;
  }

  /** Whether moving from a to b needs a jump. */
  needsJump(a: NavNode, b: NavNode) {
    return this.neighbours(a.id).some(l => l.to === b.id && l.jump);
  }
}

/** Binary min-heap of ids by priority. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, key: number) {
    let i = this.ids.length;
    this.ids.push(id);
    this.keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.ids[i] = this.ids[p]; this.keys[i] = this.keys[p];
      i = p;
    }
    this.ids[i] = id; this.keys[i] = key;
  }
  pop() {
    const top = this.ids[0];
    const id = this.ids.pop()!, key = this.keys.pop()!;
    if (this.ids.length) {
      let i = 0;
      const n = this.ids.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = key;
        if (l < n && this.keys[l] < mk) { m = l; mk = this.keys[l]; }
        if (r < n && this.keys[r] < mk) { m = r; mk = this.keys[r]; }
        if (m === i) break;
        this.ids[i] = this.ids[m]; this.keys[i] = this.keys[m];
        i = m;
      }
      this.ids[i] = id; this.keys[i] = key;
    }
    return top;
  }
}
