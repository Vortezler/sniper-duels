// A computer player. It plays one slot inside the host simulation (free-for-all: everyone
// else is an enemy) and only knows what a player could: it sees others in its field of view
// with nothing solid or leafy in between (and takes a moment to notice them, longer far away,
// crouched or in a ghillie suit), hears shots and nearby footsteps, and aims like a person:
// a reaction delay, a first error that settles, and a little sway that never goes away.
//
// Between fights it walks to firing spots on its own side, watches the far side from there,
// moves on every few seconds, and pushes forward if nothing happens for a while.
import { DEG, DT, PLAYER, RIFLE } from '../shared/constants';
import type { Command, Vec3 } from '../shared/types';
import { plantSight, type FiringSpot } from '../maps/types';
import { CROUCH_SCALE, holdAngle, raySphere } from './ballistics';
import { NavGraph, type NavNode } from './nav';
import { eyeOf, type Sim, type SimPlayer } from './world';
import { glintFactor, scopeAt } from '../shared/scopes';
import { visibility, windPush } from '../shared/weather';

/** Skill settings. Medium: beatable with cover and movement, punishing if you stand in the open. */
export const BOT = {
  /** Seconds from noticing the player to starting to aim. */
  reaction: [0.45, 0.85] as const,
  /** How fast the bot notices a visible player (per second, close and standing still). */
  spotRate: 2.2,
  /** Distance (m) at which noticing takes twice as long. */
  spotRange: 45,
  /** Half-angle of what it looks at, unscoped and scoped. */
  fov: 62 * DEG,
  scopedFov: 20 * DEG,
  /** Turn speed (rad/s) unscoped and scoped. */
  turn: 5.0,
  scopedTurn: 2.2,
  /** First aim error, how fast it settles (s), and the sway left after that (std, rad). */
  aimError: 2.4 * DEG,
  settle: 0.75,
  sway: 0.28 * DEG,
  swayTime: 0.45,
  /** Fires when the aim is within this many metres of the aim point at the target's distance. */
  fireWithin: 0.3,
  /** Fires anyway after this long on target. */
  patience: 3.2,
  /** Chance of going for the head instead of the chest. */
  headChance: 0.3,
  /** How much of the target's movement it leads (1 = perfect). */
  lead: 0.75,
  /**
   * Tracking lag: it aims where a moving target was this long ago (seconds, plus a little
   * per metre), as a person reacting to movement does. With fast bullets the lead error alone
   * hardly matters, so this is what makes strafing between shots pay off.
   */
  trackLag: [0.035, 0.0016] as const,
  /** Extra aim error after each of its own shots. */
  kick: 1.1 * DEG,
  /** How much of the wind's drift it allows for: a range, picked again for each fight. */
  windRead: [0.55, 1.05] as const,
  /** Seconds spent at a firing spot before moving on. */
  hold: [6, 12] as const,
  /** Error (m) in where it thinks a heard shot came from. */
  hearing: 7,
  /** Hears footsteps this close (m). */
  footsteps: 16,
  /** Live seconds without contact before it pushes towards the middle, then the far side. */
  pushMiddle: 45,
  pushFar: 80,
};

type State = 'idle' | 'move' | 'hold' | 'alert' | 'engage';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const gauss = () => {
  const u = Math.max(1e-9, Math.random()), v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const navCache = new WeakMap<object, NavGraph>();

export class Bot {
  private state: State = 'idle';
  private round = -1;
  private seq = 0;
  // Look.
  private yaw = 0;
  private pitch = 0;
  private zoom = 0;
  private crouch = false;
  // Route.
  private path: NavNode[] = [];
  private step = 0;
  private goal: FiringSpot | null = null;
  private progressAt = 0;
  private failures = 0;
  /** Calls of pickSpot in a row that found no route (each tries two spots). */
  private planTries = 0;
  private holdUntil = 0;
  private watch: Vec3[] = [];
  private watchIndex = 0;
  private watchUntil = 0;
  // Knowledge of the others: how sure it is of each one, and who it is fighting.
  private awareness: number[] = [];
  private target = -1;
  private lastKnown: Vec3 | null = null;
  private lastSeenAt = -Infinity;
  private alertUntil = 0;
  private contactAt = 0;
  private seenEvent = 0;
  private hp: number = PLAYER.health;
  private targetVel = { x: 0, z: 0 };
  private lastTargetPos: Vec3 | null = null;
  // Aim.
  private aimFrom = 0;
  private onTargetSince = 0;
  private error = { yaw: 0, pitch: 0, size: 0 };
  private sway = { yaw: 0, pitch: 0 };
  private head = false;
  private shotsThisFight = 0;
  /** Share of the wind drift it aims off for in this fight. */
  private windRead = 0.8;

  constructor(private sim: Sim, private readonly me = 1) {}

  /** The player slot this bot drives. */
  get slot() { return this.me; }

  private get self(): SimPlayer { return this.sim.players[this.me]; }
  private get foe(): SimPlayer | null { return this.target >= 0 ? this.sim.players[this.target] ?? null : null; }

  private nav() {
    let nav = navCache.get(this.sim.physics);
    if (!nav) {
      nav = new NavGraph(this.sim.physics, this.sim.map);
      navCache.set(this.sim.physics, nav);
    }
    return nav;
  }

  /** This tick's command for the bot's player. */
  command(): Command {
    const sim = this.sim, m = sim.match, p = this.self;
    if (m.round !== this.round) this.reset();
    // Build the walking graph a little each tick (about a millisecond).
    this.nav().warmOnce(sim.tick, m.phase === 'countdown' ? 900 : 300);
    const cmd: Command = { seq: ++this.seq, moveX: 0, moveZ: 0, yaw: this.yaw, pitch: this.pitch, jump: false, crouch: false, zoom: 0 };
    if (!p.alive || m.phase === 'finished' || m.phase === 'result') return cmd;
    if (m.phase === 'countdown') {
      // Plan late in the countdown, once the walking graph is mostly built.
      if (this.state === 'idle' && m.timer < 1.2) this.pickSpot();
      return cmd;
    }

    const now = sim.time;
    this.listen(now);
    this.look(now);

    let move: Vec3 | null = null;
    let wantZoom = 0;
    let lookAt: Vec3 | null = null;
    switch (this.state) {
      case 'engage': {
        if (!this.foe?.alive) {
          // Got them (or someone else did): look around again.
          this.target = -1;
          this.state = 'alert';
          this.alertUntil = now + rand(1, 2);
          break;
        }
        const aim = this.aim(now);
        if (aim.fire) {
          cmd.fire = { id: p.lastShot + 1, yaw: this.yaw, pitch: this.pitch };
          this.shotsThisFight++;
          this.error.yaw += gauss() * BOT.kick;
          this.error.pitch += Math.abs(gauss()) * BOT.kick * 0.6;
          this.error.size = Math.hypot(this.error.yaw, this.error.pitch);
          this.aimFrom = now;
          this.onTargetSince = 0;
        }
        wantZoom = aim.zoom;
        if (now - this.lastSeenAt > 1.6) {
          // Lost them: watch where they were, then go somewhere else.
          this.state = 'alert';
          this.alertUntil = now + rand(2.5, 4.5);
        }
        break;
      }
      case 'alert':
        lookAt = this.lastKnown;
        wantZoom = this.lastKnown && this.flat(this.lastKnown) > 40 ? 1 : 0;
        if (now > this.alertUntil) {
          if (this.shotsThisFight >= 2 || this.hp < PLAYER.health) this.pickSpot(true);
          else this.state = this.goal && this.step < this.path.length - 1 ? 'move' : 'hold';
          this.shotsThisFight = 0;
        }
        break;
      case 'hold':
        if (now > this.watchUntil && this.watch.length) {
          this.watchIndex = (this.watchIndex + 1 + Math.floor(Math.random() * 2)) % this.watch.length;
          this.watchUntil = now + rand(1.6, 3.2);
          this.zoom = Math.random() < 0.55 ? 1 : 0;
        }
        lookAt = this.watch[this.watchIndex] ?? null;
        wantZoom = this.zoom;
        cmd.crouch = this.crouch;
        if (now > this.holdUntil) this.pickSpot();
        if (p.ammo < RIFLE.magazine && now - this.lastSeenAt > 4) cmd.reload = true;
        break;
      case 'move':
        move = this.follow(now, cmd);
        // Under threat on open ground, slide now and then to get across faster and lower.
        if (move && move.y === 1 && now - this.contactAt < 6 && Math.random() < 0.02) cmd.slide = true;
        break;
      default:
        this.pickSpot();
    }

    if (lookAt) this.turnTowards(lookAt, wantZoom > 0 ? BOT.scopedTurn : BOT.turn);
    if (move) {
      const heading = Math.atan2(move.x, -move.z);
      // Look where it is going, glancing towards the far side.
      this.turnYaw(heading, BOT.turn);
      this.pitch += (0 - this.pitch) * 0.1;
      const f = { x: Math.sin(this.yaw), z: -Math.cos(this.yaw) }, r = { x: Math.cos(this.yaw), z: Math.sin(this.yaw) };
      const k = Math.min(1, Math.hypot(move.x, move.z)) * (move.y || 1);
      const d = Math.hypot(move.x, move.z) || 1;
      cmd.moveZ = ((move.x * f.x + move.z * f.z) / d) * k;
      cmd.moveX = ((move.x * r.x + move.z * r.z) / d) * k;
    }
    cmd.yaw = Math.round(this.yaw * 1e5) / 1e5;
    cmd.pitch = Math.round(this.pitch * 1e5) / 1e5;
    cmd.zoom = wantZoom;
    if (this.state === 'engage') cmd.crouch = this.crouch;
    return cmd;
  }

  // ------------------------------------------------------------- planning

  private reset() {
    this.round = this.sim.match.round;
    this.state = 'idle';
    this.path = [];
    this.goal = null;
    this.awareness = this.sim.players.map(() => 0);
    this.target = -1;
    this.lastKnown = null;
    this.lastSeenAt = -Infinity;
    this.contactAt = 0;
    this.hp = PLAYER.health;
    this.zoom = 0;
    this.crouch = false;
    this.shotsThisFight = 0;
    this.failures = 0;
    this.seenEvent = this.sim.events.at(-1)?.id ?? 0;
    this.yaw = this.self.yaw;
    this.pitch = 0;
    this.lastTargetPos = null;
  }

  /** Chooses the next firing spot and plans the walk there. */
  private pickSpot(away = false) {
    const map = this.sim.map, p = this.self, now = this.sim.time;
    // Too many bots planning this tick: try again next tick (idle bots retry every tick).
    if (!this.nav().allowRoute(this.sim.tick)) {
      if (this.state === 'hold') this.holdUntil = now + DT;
      else if (this.state !== 'move') this.state = 'idle';
      return;
    }
    const quiet = this.sim.match.phase === 'live' ? now - Math.max(this.contactAt, this.liveStart()) : 0;
    // When nothing has happened for a while, head towards the action: the last place it heard
    // someone, or the middle of the map.
    const push = quiet > BOT.pushFar ? 2 : quiet > BOT.pushMiddle ? 1 : 0;
    const focus = this.lastKnown ?? { x: 0, y: 0, z: 0 };
    const scored = map.firing
      .filter(f => f !== this.goal)
      .map(f => {
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        const fromThreat = this.lastKnown ? Math.hypot(f.x - this.lastKnown.x, f.z - this.lastKnown.z) : 60;
        const toFocus = Math.hypot(f.x - focus.x, f.z - focus.z);
        // Prefer spots 15–60 m away; when getting away from a threat, prefer far from it.
        const score = -Math.abs(d - 35) * 0.04 + (away ? fromThreat * 0.03 : 0) - push * toFocus * 0.03 + Math.random() * 1.2;
        return { f, score };
      })
      .sort((a, b) => b.score - a.score);
    const nav = this.nav();
    const start = nav.nearest(p);
    // Two searches per call at most; the next call (next tick) tries the next candidates.
    const tries = scored.slice(this.planTries * 2, this.planTries * 2 + 2);
    for (const { f } of tries) {
      const end = start && nav.nearest(f);
      const path = start && end ? nav.route(start, end, 12000) : null;
      // Skip spots that are a long way round (over the far side, say).
      if (path && this.length(path) <= Math.max(60, 2.2 * Math.hypot(f.x - p.x, f.z - p.z))) {
        this.goal = f;
        this.path = path;
        this.step = 0;
        this.progressAt = now;
        this.state = 'move';
        this.planTries = 0;
        return;
      }
    }
    if (++this.planTries < 3 && this.state !== 'move') {
      if (this.state === 'hold') this.holdUntil = now + DT;
      else this.state = 'idle';
      return;
    }
    // Nowhere to go: stay and watch.
    this.planTries = 0;
    this.startHold();
  }

  private length(path: NavNode[]) {
    let l = 0;
    for (let i = 1; i < path.length; i++) l += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    return l;
  }

  private liveStart() {
    // The live timer counts down from the round limit.
    return this.sim.time - (this.sim.match.limit - this.sim.match.timer);
  }

  private startHold() {
    const now = this.sim.time, map = this.sim.map, eye = eyeOf(this.self);
    this.state = 'hold';
    this.path = [];
    this.failures = 0;
    this.holdUntil = now + rand(BOT.hold[0], BOT.hold[1]);
    this.crouch = Math.random() < 0.35;
    const me = this.self;
    const candidates: Vec3[] = [...map.firing, ...map.high]
      .filter(v => Math.hypot(v.x - me.x, v.z - me.z) > 12)
      .map(v => ({ x: v.x, y: v.y + 1.3, z: v.z }));
    // Nothing marked on this map (or all close by): scan all round.
    if (candidates.length < 3) {
      const start = Math.random() * Math.PI * 2;
      for (let k = 0; k < 6; k++) {
        const yaw = start + (k * Math.PI) / 3;
        candidates.push({ x: me.x + Math.sin(yaw) * 60, y: me.y + 1.5, z: me.z - Math.cos(yaw) * 60 });
      }
    }
    const open = candidates.filter(v => this.sim.physics.clear(eye, v) || Math.random() < 0.15);
    this.watch = (open.length ? open : candidates).sort(() => Math.random() - 0.5).slice(0, 5);
    this.watchIndex = 0;
    this.watchUntil = now + rand(1.2, 2.5);
  }

  /** Steering along the planned route. Returns the move direction (y = speed factor) or null on arrival. */
  private follow(now: number, cmd: Command): Vec3 | null {
    const p = this.self, nav = this.nav();
    if (!this.path.length) { this.startHold(); return null; }
    // Where we are on the route: the closest of the next few spots (so cutting a corner past
    // one never sends us back to it).
    let best = this.step, bestD = Infinity;
    for (let k = this.step; k <= Math.min(this.step + 6, this.path.length - 1); k++) {
      const n = this.path[k];
      if (Math.abs(n.y - p.y) > 1.6) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z) + Math.abs(n.y - p.y) * 0.5;
      if (d <= bestD) { bestD = d; best = k; }
    }
    if (best > this.step) { this.step = best; this.progressAt = now; }
    const last = this.path[this.path.length - 1];
    if (this.step >= this.path.length - 1 && Math.hypot(last.x - p.x, last.z - p.z) < 0.8) { this.startHold(); return null; }
    const next = this.path[Math.min(this.step + 1, this.path.length - 1)];
    let target = next;
    nav.neighbours(next.id); // works out the edge flag
    const careful = !!next.edge || !!this.path[this.step].edge;
    // Look a little further ahead on open, level ground to smooth the grid zig-zag.
    if (!careful) {
      for (let k = this.step + 2; k <= Math.min(this.step + 4, this.path.length - 1); k++) {
        const n = this.path[k];
        nav.neighbours(n.id);
        if (Math.abs(n.y - next.y) > 0.3 || n.edge || nav.needsJump(this.path[k - 1], n) || !this.wide(p, n)) break;
        target = n;
      }
    }
    const prev = this.path[this.step];
    if (nav.needsJump(prev, next) && Math.hypot(next.x - p.x, next.z - p.z) < 1.4) cmd.jump = true;
    // Stuck: hop (never next to a drop), then plan again, then give up on this spot.
    if (now - this.progressAt > 1.2 && !careful) cmd.jump = true;
    if (now - this.progressAt > 3) {
      this.progressAt = now;
      if (++this.failures > 2) { this.failures = 0; this.pickSpot(); return null; }
      const start = nav.nearest(p), end = this.goal && nav.nearest(this.goal);
      const path = start && end ? nav.route(start, end) : null;
      if (path) { this.path = path; this.step = 0; } else { this.pickSpot(); return null; }
    }
    if (careful) {
      // Next to a drop: head for the spot, but keep away from open sides.
      const d = Math.hypot(target.x - p.x, target.z - p.z) || 1;
      const ux = (target.x - p.x) / d, uz = (target.z - p.z) / d;
      const push = nav.support(p.x, p.y, p.z, 0.45);
      // Only the sideways part of the push, so it never cancels the way forward.
      const along = push.x * ux + push.z * uz;
      const k = push.open ? 0.9 : 0;
      return { x: ux + (push.x - along * ux) * k, y: 0.55, z: uz + (push.z - along * uz) * k };
    }
    return { x: target.x - p.x, y: 1, z: target.z - p.z };
  }

  /** Room for a body to walk straight from the player to a spot (three parallel rays at knee height). */
  private wide(p: Vec3, n: NavNode) {
    const dx = n.x - p.x, dz = n.z - p.z, l = Math.hypot(dx, dz) || 1;
    const ox = (-dz / l) * 0.42, oz = (dx / l) * 0.42;
    const y = Math.max(p.y, n.y) + 0.5;
    return [-1, 0, 1].every(k => this.sim.physics.clear({ x: p.x + ox * k, y, z: p.z + oz * k }, { x: n.x + ox * k, y, z: n.z + oz * k }));
  }

  // ------------------------------------------------------------- senses

  /** Whether the bot can see a point on the player from its eye: no solid and no leaves between. */
  private canSee(eye: Vec3, point: Vec3) {
    if (!this.sim.physics.clear(eye, point)) return false;
    const dx = point.x - eye.x, dy = point.y - eye.y, dz = point.z - eye.z;
    const length = Math.hypot(dx, dy, dz);
    const dir = { x: dx / length, y: dy / length, z: dz / length };
    for (const plant of this.sim.map.plants) {
      if (Math.abs(plant.x - eye.x) > length + 12 && Math.abs(plant.x - point.x) > 12) continue;
      const s = plantSight(plant);
      const t = raySphere(eye, dir, s.c, s.r * 0.85);
      if (t >= 0 && t <= length - 0.5) return false;
    }
    return true;
  }

  private targetPoints(f: SimPlayer) {
    const k = f.crouch ? CROUCH_SCALE : 1;
    return { head: { x: f.x, y: f.y + 1.62 * k, z: f.z }, chest: { x: f.x, y: f.y + 1.2 * k, z: f.z } };
  }

  private flat(v: Vec3) {
    return Math.hypot(v.x - this.self.x, v.z - this.self.z);
  }

  /** Sight and noticing, for everyone else. Checked every other tick (staggered per bot). */
  private look(now: number) {
    const p = this.self, players = this.sim.players;
    const f = this.foe;
    // Track the target's velocity every tick (for leading).
    if (f && this.lastTargetPos) {
      const vx = (f.x - this.lastTargetPos.x) / DT, vz = (f.z - this.lastTargetPos.z) / DT;
      this.targetVel.x += (vx - this.targetVel.x) * 0.15;
      this.targetVel.z += (vz - this.targetVel.z) * 0.15;
    }
    this.lastTargetPos = f ? { x: f.x, y: f.y, z: f.z } : null;
    if ((this.sim.tick + this.me) % 2) return;
    const dt = 2 * DT;
    const eye = eyeOf(p);
    const cone = p.zoom > 0 ? BOT.scopedFov : BOT.fov;
    // Fog, rain, snow and dust: nothing past the visibility, and slower to notice near it.
    const seeTo = Math.min(400, visibility(this.sim.weatherView));
    const fx = Math.sin(this.yaw) * Math.cos(this.pitch), fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * Math.cos(this.pitch);
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < players.length; i++) {
      const o = players[i];
      if (i === this.me) continue;
      if (!o.alive) { this.awareness[i] = 0; continue; }
      const { head, chest } = this.targetPoints(o);
      const tx = chest.x - eye.x, ty = chest.y - eye.y, tz = chest.z - eye.z;
      const d = Math.hypot(tx, ty, tz);
      const angle = Math.acos(Math.max(-1, Math.min(1, (fx * tx + fy * ty + fz * tz) / d)));
      // Cheap tests first: in view (or right next to us), then a clear line.
      const visible = (d < 4 || angle < cone) && d < seeTo && (this.canSee(eye, chest) || this.canSee(eye, head));
      let aw = this.awareness[i] ?? 0;
      if (visible) {
        let rate = BOT.spotRate / (1 + d / BOT.spotRange);
        if (Math.hypot(o.vx, o.vz) > 1) rate *= 1.8;
        if (o.crouch) rate *= 0.6;
        if (this.sim.map.ghillie) rate *= 0.55;
        if (p.zoom > 0) rate *= 2.2;
        if (o.zoom > 0 && glintFactor(scopeAt(this.sim.scopes[i] ?? 0), o.zoom) > 0) {
          // Scope glint when they aim this way (low-power scopes have none).
          const oe = eyeOf(o);
          const back = { x: eye.x - oe.x, y: eye.y - oe.y, z: eye.z - oe.z };
          const bl = Math.hypot(back.x, back.y, back.z);
          const fa = (Math.sin(o.yaw) * Math.cos(o.pitch) * back.x + Math.sin(o.pitch) * back.y - Math.cos(o.yaw) * Math.cos(o.pitch) * back.z) / bl;
          if (fa > Math.cos(15 * DEG)) rate *= 2.5;
        }
        if (angle > cone * 0.6) rate *= 0.5;
        if (seeTo < 400) rate *= Math.max(0.15, 1 - d / seeTo);
        aw = Math.min(1.5, aw + rate * dt);
        if (aw >= 1) {
          if (i === this.target) this.lastSeenAt = now;
          // The nearest one it is sure of is the one to fight.
          const score = -d + (i === this.target ? 25 : 0);
          if (score > bestScore) { bestScore = score; best = i; }
        }
      } else {
        aw = Math.max(0, aw - 0.35 * dt);
      }
      this.awareness[i] = aw;
    }
    if (best < 0) return;
    const o = players[best];
    this.lastKnown = { x: o.x, y: o.y, z: o.z };
    this.contactAt = now;
    // Switch only when not already fighting someone it can see.
    if (this.state !== 'engage' || (best !== this.target && now - this.lastSeenAt > 0.8)) this.engage(now, best);
    if (best === this.target) this.lastSeenAt = now;
  }

  /** Shots, near misses, footsteps and being hit. */
  private listen(now: number) {
    const p = this.self;
    for (const e of this.sim.events) {
      if (e.id <= this.seenEvent) continue;
      this.seenEvent = e.id;
      if (e.kind === 'shot' && e.by !== this.me) {
        // Louder when close; far shots only now and then turn its head.
        const d = Math.hypot(e.o.x - p.x, e.o.z - p.z);
        if (d < 150 || Math.random() < 0.3) {
          this.hearAt({ x: e.o.x + gauss() * BOT.hearing * 0.5, y: e.o.y - 1.5, z: e.o.z + gauss() * BOT.hearing * 0.5 }, now, e.by, 0.35);
        }
      } else if (e.kind === 'hit' && e.victim === this.me) {
        const shooter = this.sim.players[e.by];
        if (shooter) this.hearAt({ x: shooter.x + gauss() * 3, y: shooter.y, z: shooter.z + gauss() * 3 }, now, e.by, 0.6);
      }
    }
    if (p.hp < this.hp) this.hp = p.hp;
    if (this.state === 'engage' || (this.lastKnown && now - this.contactAt < 2)) return;
    this.sim.players.forEach((o, i) => {
      if (i === this.me || !o.alive || !o.ground || o.crouch || Math.hypot(o.vx, o.vz) < 2.5 || this.flat(o) > BOT.footsteps) return;
      this.hearAt({ x: o.x, y: o.y, z: o.z }, now, i, 0.15);
    });
  }

  private hearAt(where: Vec3, now: number, who: number, boost: number) {
    this.lastKnown = where;
    this.contactAt = now;
    this.awareness[who] = Math.min(0.95, (this.awareness[who] ?? 0) + boost);
    if (this.state !== 'engage') {
      this.state = 'alert';
      this.alertUntil = now + rand(3, 5);
    }
  }

  // ------------------------------------------------------------- shooting

  private engage(now: number, who: number) {
    if (who !== this.target) {
      this.target = who;
      this.targetVel = { x: 0, z: 0 };
      this.lastTargetPos = null;
    }
    this.lastSeenAt = now;
    this.state = 'engage';
    this.aimFrom = now + rand(BOT.reaction[0], BOT.reaction[1]);
    this.onTargetSince = 0;
    const a = Math.random() * Math.PI * 2;
    this.error = { yaw: Math.cos(a) * BOT.aimError, pitch: Math.sin(a) * BOT.aimError, size: BOT.aimError };
    this.head = Math.random() < BOT.headChance;
    this.windRead = rand(BOT.windRead[0], BOT.windRead[1]);
  }

  /** Turns the sights onto the player and decides when to fire. */
  private aim(now: number): { fire: boolean; zoom: number } {
    const p = this.self, f = this.foe!;
    const eye = eyeOf(p);
    const pts = this.targetPoints(f);
    // Stand up if crouching hides the player.
    this.crouch = this.canSee({ x: p.x, y: p.y + PLAYER.eyeCrouch, z: p.z }, pts.chest);
    let point = this.head ? pts.head : pts.chest;
    const d = Math.hypot(point.x - eye.x, point.y - eye.y, point.z - eye.z);
    const flight = d / RIFLE.muzzleVelocity;
    const ahead = flight * BOT.lead - (BOT.trackLag[0] + BOT.trackLag[1] * d);
    // Aim off into the wind, by its own rough reading of it.
    const push = windPush(this.sim.weatherView), drift = 0.5 * flight * flight * this.windRead;
    point = { x: point.x + this.targetVel.x * ahead - push.x * drift, y: point.y, z: point.z + this.targetVel.z * ahead - push.z * drift };
    const dx = point.x - eye.x, dz = point.z - eye.z, dy = point.y - eye.y;
    const flat = Math.hypot(dx, dz);
    const idealYaw = Math.atan2(dx, -dz);
    const idealPitch = Math.atan2(dy, flat) + holdAngle(Math.hypot(flat, dy));
    const zoom = d > 75 ? 2 : d > 30 ? 1 : 0;
    if (now < this.aimFrom) {
      // Still reacting: start turning, roughly.
      this.turnTowardsAngles(idealYaw + this.error.yaw * 2, idealPitch + this.error.pitch * 2, BOT.turn * 0.6);
      return { fire: false, zoom: 0 };
    }
    // First error settles; the sway wanders.
    const decay = Math.exp(-DT / BOT.settle);
    this.error.yaw *= decay;
    this.error.pitch *= decay;
    const s = Math.exp(-DT / BOT.swayTime), kick = BOT.sway * Math.sqrt(1 - s * s);
    this.sway.yaw = this.sway.yaw * s + gauss() * kick;
    this.sway.pitch = this.sway.pitch * s + gauss() * kick;
    const wantYaw = idealYaw + this.error.yaw + this.sway.yaw;
    const wantPitch = idealPitch + this.error.pitch + this.sway.pitch;
    this.turnTowardsAngles(wantYaw, wantPitch, p.zoom > 0 ? BOT.scopedTurn * 2 : BOT.turn);
    const off = Math.hypot(wrap(this.yaw - idealYaw) * Math.cos(idealPitch), this.pitch - idealPitch);
    const still = Math.hypot(p.vx, p.vz) < RIFLE.stillSpeed && p.ground;
    const ready = this.sim.canFire(p) && still && (zoom === 0 || p.zoom > 0) && f.alive && now - this.lastSeenAt < 0.25;
    if (!ready) { this.onTargetSince = 0; return { fire: false, zoom }; }
    if (!this.onTargetSince) this.onTargetSince = now;
    const within = Math.atan2(BOT.fireWithin * (this.head ? 0.6 : 1), d);
    const fire = off < within || (now - this.onTargetSince > BOT.patience && off < within * 4);
    if (fire && Math.random() < 0.5) this.head = Math.random() < BOT.headChance;
    return { fire, zoom };
  }

  // ------------------------------------------------------------- turning

  private turnYaw(target: number, rate: number) {
    const diff = wrap(target - this.yaw);
    const max = rate * DT;
    this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, diff)));
  }

  private turnTowardsAngles(yaw: number, pitch: number, rate: number) {
    // Ease in: fast when far off, gentle when close, like a hand on a mouse.
    const dy = wrap(yaw - this.yaw), dp = pitch - this.pitch;
    const step = Math.min(rate * DT, Math.hypot(dy, dp) * 0.35 + 0.0004);
    const len = Math.hypot(dy, dp) || 1;
    const k = Math.min(1, step / len);
    this.yaw = wrap(this.yaw + dy * k);
    this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch + dp * k));
  }

  private turnTowards(v: Vec3, rate: number) {
    const eye = eyeOf(this.self);
    const dx = v.x - eye.x, dz = v.z - eye.z;
    this.turnTowardsAngles(Math.atan2(dx, -dz), Math.atan2(v.y - eye.y, Math.hypot(dx, dz)), rate);
  }
}
