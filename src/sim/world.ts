// The authoritative match: runs on the host at a fixed 64 Hz. The guest uses `movePlayer`
// alone to predict its own motion with the same code.
import { DT, NET, PLAYER, RIFLE } from '../shared/constants';
import type { Command, DeathCause, FireRequest, GameEvent, MapId, NewEvent, PlayerView, Settings, Vec3 } from '../shared/types';
import type { MapDef } from '../maps/types';
import { getMap } from '../maps';
import { PhysicsWorld, type Body } from './physics';
import { aimDir, hitboxes, scale, segmentHit, spreadAim, spreadFor, stepBullet, type Pose } from './ballistics';
import { advance, applyHit, moveSpeed, newMatch, recordDeath, recordDraw, velocity, type MatchState, type Transition } from './rules';

export interface SimPlayer extends PlayerView {
  body: Body;
  name: string;
  /** Sim time at which reload / bolt finish. */
  reloadUntil: number;
  boltUntil: number;
  jumpHeld: boolean;
}

export interface Bullet {
  owner: number;
  shot: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Ticks to rewind the target for lag compensation (guest shots). */
  rewind: number;
  path: Vec3[];
}

export const eyeHeight = (crouch: boolean) => (crouch ? PLAYER.eyeCrouch : PLAYER.eyeStand);
export const eyeOf = (p: { x: number; y: number; z: number; crouch: boolean }): Vec3 =>
  ({ x: p.x, y: p.y + eyeHeight(p.crouch), z: p.z });

export function blankPlayer(body: Body, name: string): SimPlayer {
  return {
    body, name, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, ground: true,
    zoom: 0, hp: PLAYER.health, alive: true, ammo: RIFLE.magazine, reloadLeft: 0, boltLeft: 0,
    lastShot: 0, reloadUntil: 0, boltUntil: 0, jumpHeld: false,
  };
}

/** One tick of character motion. Shared by host simulation and guest prediction. */
export function movePlayer(physics: PhysicsWorld, p: SimPlayer, c: Command, canMove: boolean) {
  p.yaw = c.yaw;
  p.pitch = Math.max(-1.5, Math.min(1.5, c.pitch));
  const mx = canMove ? c.moveX : 0, mz = canMove ? c.moveZ : 0;
  const crouch = canMove ? c.crouch : p.crouch;
  const speed = moveSpeed(p.zoom, crouch);
  const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  [p.vx, p.vz] = velocity(p.vx, p.vz, mx * cos + mz * sin, mx * sin - mz * cos, speed, p.ground);
  const jump = canMove && c.jump;
  if (jump && !p.jumpHeld && p.ground) {
    p.vy = PLAYER.jumpSpeed;
    p.ground = false;
  }
  p.jumpHeld = jump;
  p.vy -= PLAYER.gravity * DT;
  const wasGround = p.ground;
  const y0 = p.y;
  p.ground = physics.move(p.body, p, crouch, { x: p.vx * DT, y: p.vy * DT, z: p.vz * DT });
  p.crouch = p.body.crouch;
  if (p.ground) {
    if (p.vy < 0) p.vy = 0;
    if (!wasGround) {
      const k = Math.min(1, (1.1 * speed) / (Math.hypot(p.vx, p.vz) || 1));
      p.vx *= k;
      p.vz *= k;
    }
  } else if (p.vy > 0 && p.y - y0 < p.vy * DT * 0.5) {
    p.vy = 0; // Bumped a ceiling.
  }
}

export interface SimOptions {
  settings: Settings;
  names: [string, string];
  seed?: number;
}

export class Sim {
  map!: MapDef;
  physics!: PhysicsWorld;
  players!: [SimPlayer, SimPlayer];
  match: MatchState;
  bullets: Bullet[] = [];
  tick = 0;
  seed: number;
  /** Changes whenever a new match starts, so a guest can tell a restart from a late packet. */
  matchId: number;
  names: [string, string];
  private nextEvent = 1;
  events: GameEvent[] = [];
  private history: Pose[][] = [[], []];
  /** Ticks of rewind for each player's shots (lag compensation), set by the host session. */
  rewind = [0, 0];
  onEvent?: (e: GameEvent) => void;

  constructor(opts: SimOptions) {
    this.names = opts.names;
    this.seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
    this.matchId = Math.floor(Math.random() * 2 ** 31);
    this.match = newMatch(opts.settings);
    this.load(this.match.map);
    this.spawn();
  }

  get time() {
    return this.tick * DT;
  }

  private load(id: MapId) {
    if (this.map?.id === id && this.physics) return;
    this.physics?.free();
    this.map = getMap(id);
    this.physics = new PhysicsWorld(this.map);
    const old = this.players;
    this.players = [0, 1].map(i => {
      const p = blankPlayer(this.physics.createBody({ x: 0, y: 0, z: 0 }), this.names[i]);
      if (old) p.lastShot = old[i].lastShot;
      return p;
    }) as [SimPlayer, SimPlayer];
  }

  /** Puts both players at their spawns for the current round with full health and ammo. */
  private spawn() {
    this.bullets = [];
    this.history = [[], []];
    this.players.forEach((p, i) => {
      const s = this.map.spawns[i ^ this.match.swap];
      Object.assign(p, {
        x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, yaw: s.yaw, pitch: 0, ground: true, zoom: 0,
        hp: PLAYER.health, alive: true, ammo: RIFLE.magazine, reloadUntil: 0, boltUntil: 0, jumpHeld: false,
      });
      this.physics.setCrouch(p.body, false);
      p.crouch = false;
      this.physics.enable(p.body, true);
      this.physics.place(p.body, p);
    });
  }

  restart(settings: Settings) {
    this.match = newMatch(settings);
    this.matchId = Math.floor(Math.random() * 2 ** 31);
    this.seed = Math.floor(Math.random() * 2 ** 31);
    this.load(this.match.map);
    for (const p of this.players) p.lastShot = 0;
    this.spawn();
  }

  emit(e: NewEvent) {
    const event = { ...e, id: this.nextEvent++ } as GameEvent;
    this.events.push(event);
    if (this.events.length > 96) this.events.shift();
    this.onEvent?.(event);
    return event;
  }

  /** Advances one tick with each player's command for this tick (null keeps the last input). */
  step(cmds: [Command | null, Command | null]) {
    const m = this.match;
    const canMove = m.phase === 'live';
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const c = cmds[i];
      if (!p.alive || !c) continue;
      if (c.reload) this.reload(p);
      // Scope: honoured only with the bolt closed and no reload under way.
      const busy = this.time < p.boltUntil - 1e-9 || this.time < p.reloadUntil - 1e-9;
      p.zoom = busy || m.phase === 'finished' ? 0 : Math.max(0, Math.min(2, Math.round(c.zoom) || 0));
      movePlayer(this.physics, p, c, canMove);
      if (c.fire) this.fire(i, c.fire);
    }
    for (const p of this.players) {
      if (p.alive && p.ammo <= 0 && p.reloadUntil <= this.time && this.time >= p.boltUntil) this.reload(p);
      if (p.reloadUntil > 0 && this.time >= p.reloadUntil - 1e-9) {
        p.ammo = RIFLE.magazine;
        p.reloadUntil = 0;
      }
      p.reloadLeft = Math.max(0, p.reloadUntil - this.time);
      p.boltLeft = Math.max(0, p.boltUntil - this.time);
    }
    this.record();
    this.stepBullets();
    if (m.phase === 'live') {
      this.players.forEach((p, i) => {
        if (p.alive && p.y < this.map.killY) this.kill(i, 1 - i, 'fall', []);
      });
      this.resolveDeaths();
    }
    this.tick++;
    const t = advance(m, DT);
    if (t) this.transition(t);
    return t;
  }

  private transition(t: Transition) {
    if (t === 'next') {
      this.load(this.match.map);
      this.spawn();
    }
  }

  private record() {
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const h = this.history[i];
      h.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch });
      if (h.length > 40) h.shift();
    }
  }

  /** Pose of a player `ticks` ago (0 = now). */
  poseAt(i: number, ticks: number): Pose {
    const h = this.history[i];
    if (!h.length) {
      const p = this.players[i];
      return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch };
    }
    return h[Math.max(0, h.length - 1 - Math.min(ticks, h.length - 1))];
  }

  canFire(p: SimPlayer, slack = 0) {
    return p.alive && this.match.phase === 'live' && p.ammo > 0
      && this.time >= p.boltUntil - slack - 1e-9 && (p.reloadUntil === 0 || this.time >= p.reloadUntil - slack);
  }

  /** Validates and fires a shot. The guest's shots get timing slack for jitter. */
  fire(i: number, req: FireRequest) {
    const p = this.players[i];
    if (!Number.isInteger(req.id) || req.id !== p.lastShot + 1) return false;
    if (!Number.isFinite(req.yaw) || !Number.isFinite(req.pitch) || Math.abs(req.pitch) > 1.6) return false;
    if (!this.canFire(p, i === 1 ? NET.timingSlack : 0)) return false;
    if (p.reloadUntil > 0) { p.ammo = RIFLE.magazine; p.reloadUntil = 0; }
    p.lastShot = req.id;
    p.ammo -= 1;
    p.boltUntil = this.time + RIFLE.boltCycle;
    const cone = spreadFor(p.zoom, Math.hypot(p.vx, p.vz), p.ground);
    p.zoom = 0;
    const aim = spreadAim(req.yaw, req.pitch, cone, this.seed, i, req.id);
    const origin = eyeOf(p);
    const vel = scale(aimDir(aim.yaw, aim.pitch), RIFLE.muzzleVelocity);
    this.bullets.push({ owner: i, shot: req.id, pos: origin, vel, age: 0, rewind: this.rewind[i], path: [origin] });
    this.emit({ kind: 'shot', by: i, shot: req.id, o: origin, v: vel, t: this.time });
    return true;
  }

  reload(p: SimPlayer) {
    if (!p.alive || p.ammo >= RIFLE.magazine || p.reloadUntil > 0) return;
    p.reloadUntil = Math.max(this.time, p.boltUntil) + RIFLE.reload;
    p.zoom = 0;
  }

  private stepBullets() {
    const keep: Bullet[] = [];
    for (const b of this.bullets) {
      const next = stepBullet(b.pos, b.vel, DT);
      const wall = this.physics.segment(b.pos, next.pos);
      const target = 1 - b.owner;
      const victim = this.players[target];
      let hit: ReturnType<typeof segmentHit> = null;
      if (victim.alive && this.match.phase === 'live') {
        hit = segmentHit(b.pos, next.pos, hitboxes(this.poseAt(target, b.rewind)));
      }
      if (hit && (!wall || hit.t <= wall.t)) {
        const at = { x: b.pos.x + (next.pos.x - b.pos.x) * hit.t, y: b.pos.y + (next.pos.y - b.pos.y) * hit.t,
          z: b.pos.z + (next.pos.z - b.pos.z) * hit.t };
        b.path.push(at);
        const result = applyHit(victim.hp, hit.group);
        victim.hp = result.hp;
        this.emit({ kind: 'hit', by: b.owner, victim: target, head: hit.group === 'head', pos: at, hp: victim.hp });
        if (result.dead) this.kill(target, b.owner, hit.group === 'head' ? 'head' : 'body', b.path);
        continue;
      }
      if (wall) {
        this.emit({ kind: 'impact', pos: wall.point, normal: wall.normal, mat: wall.mat });
        continue;
      }
      b.pos = next.pos;
      b.vel = next.vel;
      b.age += DT;
      if (b.path.length < 400) b.path.push(b.pos);
      if (b.age < RIFLE.lifetime && b.pos.y > this.map.killY - 60) keep.push(b);
    }
    this.bullets = keep;
  }

  private deaths: { victim: number; by: number; cause: DeathCause; path: Vec3[] }[] = [];

  private kill(victim: number, by: number, cause: DeathCause, path: Vec3[]) {
    const p = this.players[victim];
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.zoom = 0;
    this.physics.enable(p.body, false);
    // Keep the replay path small enough for one packet: at most 80 points, ends included.
    const step = Math.max(1, Math.ceil(path.length / 80));
    const trimmed = path.filter((_, k) => k % step === 0 || k === path.length - 1);
    this.deaths.push({ victim, by, cause, path: trimmed });
  }

  /** Deaths on the same tick cancel out: the round is replayed. */
  private resolveDeaths() {
    const deaths = this.deaths;
    this.deaths = [];
    if (!deaths.length) return;
    if (deaths.length > 1) {
      if (recordDraw(this.match, 'Both players went down together. The round is replayed.')) this.bullets = [];
      return;
    }
    const d = deaths[0];
    if (recordDeath(this.match, d.victim, d.by, d.cause, this.names)) {
      this.emit({ kind: 'death', by: d.by, victim: d.victim, cause: d.cause, path: d.path, round: this.match.round });
      this.bullets = [];
    }
  }

  free() {
    this.physics.free();
  }
}
