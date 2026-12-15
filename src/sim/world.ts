// The authoritative match: runs on the host at a fixed 64 Hz. The guest uses `movePlayer`
// alone to predict its own motion with the same code.
import { DT, NET, PLAYER, RIFLE, ROUND, SLIDE } from '../shared/constants';
import type { Command, DeathCause, FireRequest, GameEvent, MapId, NewEvent, PlayerView, Settings, Vec3 } from '../shared/types';
import type { MapDef } from '../maps/types';
import { getMap } from '../maps';
import { PhysicsWorld, type Body } from './physics';
import { aimDir, hitboxes, scale, segmentHit, spreadAim, spreadFor, stepBullet, type Pose } from './ballistics';
import { advance, applyHit, moveSpeed, newMatch, recordDeaths, recordDraw, velocity, type MatchState, type Transition } from './rules';
import { pickSpawns } from './spawns';
import { WeatherSim } from './weather';
import { windPush, type WeatherView } from '../shared/weather';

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
    lastShot: 0, reloadUntil: 0, boltUntil: 0, jumpHeld: false, slide: 0, slideCool: 0,
  };
}

/** One tick of character motion. Shared by host simulation and guest prediction. */
export function movePlayer(physics: PhysicsWorld, p: SimPlayer, c: Command, canMove: boolean) {
  p.yaw = c.yaw;
  p.pitch = Math.max(-1.5, Math.min(1.5, c.pitch));
  const mx = canMove ? c.moveX : 0, mz = canMove ? c.moveZ : 0;
  const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  const wx = mx * cos + mz * sin, wz = mx * sin - mz * cos;
  // Slide: starts from a run on the ground, keeps the body low, skids and slows down.
  p.slideCool = Math.max(0, p.slideCool - DT);
  const flat = Math.hypot(p.vx, p.vz);
  if (canMove && c.slide && p.slide <= 0 && p.slideCool <= 0 && p.ground && p.zoom === 0 && flat >= SLIDE.minSpeed) {
    const k = Math.max(flat, SLIDE.boost) / flat;
    p.vx *= k;
    p.vz *= k;
    p.slide = SLIDE.duration;
    p.slideCool = SLIDE.cooldown;
  }
  const crouch = p.slide > 0 || (canMove ? c.crouch : p.crouch);
  const speed = moveSpeed(p.zoom, crouch);
  if (p.slide > 0 && p.ground) {
    let v = Math.hypot(p.vx, p.vz);
    let dir = v > 1e-6 ? Math.atan2(p.vz, p.vx) : 0;
    const wish = Math.hypot(wx, wz);
    if (wish > 0.1) {
      const turn = Math.atan2(Math.sin(Math.atan2(wz, wx) - dir), Math.cos(Math.atan2(wz, wx) - dir));
      dir += Math.max(-SLIDE.steer * DT, Math.min(SLIDE.steer * DT, turn));
    }
    v = Math.max(0, v - SLIDE.friction * DT);
    p.vx = Math.cos(dir) * v;
    p.vz = Math.sin(dir) * v;
    p.slide = v < SLIDE.endSpeed ? 0 : Math.max(0, p.slide - DT);
  } else {
    if (p.slide > 0) p.slide = Math.max(0, p.slide - DT);
    [p.vx, p.vz] = velocity(p.vx, p.vz, wx, wz, speed, p.ground);
  }
  const jump = canMove && c.jump;
  if (jump && !p.jumpHeld && p.ground) {
    // Jumping out of a slide keeps its speed.
    p.vy = PLAYER.jumpSpeed;
    p.ground = false;
    p.slide = 0;
  }
  p.jumpHeld = jump;
  p.vy -= PLAYER.gravity * DT;
  const wasGround = p.ground;
  const y0 = p.y;
  p.ground = physics.move(p.body, p, crouch, { x: p.vx * DT, y: p.vy * DT, z: p.vz * DT });
  p.crouch = p.body.crouch;
  if (p.ground) {
    if (p.vy < 0) p.vy = 0;
    if (!wasGround && p.slide <= 0) {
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
  /** One name per player slot: the people first (host at 0), then any bots. */
  names: string[];
  seed?: number;
  /** Slots that sit out until they join (people not connected yet). */
  absent?: number[];
}

export class Sim {
  map!: MapDef;
  physics!: PhysicsWorld;
  players: SimPlayer[] = [];
  match: MatchState;
  bullets: Bullet[] = [];
  tick = 0;
  seed: number;
  /** Changes whenever a new match starts, so a guest can tell a restart from a late packet. */
  matchId: number;
  names: string[];
  private nextEvent = 1;
  events: GameEvent[] = [];
  private history: Pose[][] = [];
  /** Ticks of rewind for each player's shots (lag compensation), set by the host session. */
  rewind: number[];
  /** Timing tolerance for each player's shots: remote players get some for network jitter. */
  slack: number[];
  /** Slots that sit out from the next round on (left the match, or not connected yet). */
  absent = new Set<number>();
  /** Each player's scope (index into SCOPES), set by the host session; bots read it for glint. */
  scopes: number[];
  weather: WeatherSim;
  onEvent?: (e: GameEvent) => void;

  constructor(opts: SimOptions) {
    this.names = opts.names;
    this.seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
    this.matchId = Math.floor(Math.random() * 2 ** 31);
    this.rewind = opts.names.map(() => 0);
    this.slack = opts.names.map((_, i) => (i === 0 ? 0 : NET.timingSlack));
    this.scopes = opts.names.map(() => 0);
    this.match = newMatch(opts.settings, opts.names.length);
    this.weather = this.newWeather();
    opts.absent?.forEach(i => this.absent.add(i));
    this.load(this.match.map);
    this.spawn();
  }

  get time() {
    return this.tick * DT;
  }

  private newWeather() {
    const s = this.match.settings;
    return new WeatherSim({ enabled: !!s.weather, overlap: !!s.overlap });
  }

  /** The weather everyone sees now. */
  get weatherView(): WeatherView {
    return this.weather.view;
  }

  private load(id: MapId) {
    if (this.map?.id === id && this.physics && this.players.length === this.names.length) return;
    this.physics?.free();
    this.map = getMap(id);
    this.physics = new PhysicsWorld(this.map);
    const old = this.players;
    this.players = this.names.map((name, i) => {
      const p = blankPlayer(this.physics.createBody({ x: 0, y: 0, z: 0 }), name);
      if (old[i]) p.lastShot = old[i].lastShot;
      return p;
    });
  }

  /** Puts every present player at a fresh random spawn with full health and ammo. */
  private spawn() {
    this.bullets = [];
    this.weather.reset(this.seed, this.match.round, this.map.id);
    this.history = this.players.map(() => []);
    this.match.present = this.players.map((_, i) => !this.absent.has(i));
    const playing = this.players.filter((_, i) => this.match.present[i]);
    const spots = pickSpawns(this.physics, this.map, playing.length);
    let k = 0;
    this.players.forEach((p, i) => {
      const here = this.match.present[i];
      const s = here ? spots[k++] : { x: 0, y: this.map.killY - 50, z: 0, yaw: 0 };
      Object.assign(p, {
        x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, yaw: s.yaw, pitch: 0, ground: true, zoom: 0,
        hp: here ? PLAYER.health : 0, alive: here, ammo: RIFLE.magazine, reloadUntil: 0, boltUntil: 0, jumpHeld: false,
        slide: 0, slideCool: 0,
      });
      this.physics.setCrouch(p.body, false);
      p.crouch = false;
      this.physics.enable(p.body, here);
      this.physics.place(p.body, p);
    });
  }

  restart(settings: Settings) {
    this.match = newMatch(settings, this.names.length);
    this.matchId = Math.floor(Math.random() * 2 ** 31);
    this.seed = Math.floor(Math.random() * 2 ** 31);
    this.weather = this.newWeather();
    this.load(this.match.map);
    for (const p of this.players) p.lastShot = 0;
    this.spawn();
  }

  /**
   * A player leaves the match (or drops out): out of this round at once, and out of later
   * rounds until `join` is called. Their score stays.
   */
  leave(i: number) {
    this.absent.add(i);
    const p = this.players[i];
    if (!p?.alive) return;
    p.alive = false;
    p.hp = 0;
    p.zoom = 0;
    this.physics.enable(p.body, false);
    if (this.match.phase === 'live') this.deaths.push({ victim: i, by: i, cause: 'left', path: [] });
  }

  /** A player who was away plays again from the next round. */
  join(i: number) {
    this.absent.delete(i);
  }

  emit(e: NewEvent) {
    const event = { ...e, id: this.nextEvent++ } as GameEvent;
    this.events.push(event);
    if (this.events.length > 96) this.events.shift();
    this.onEvent?.(event);
    return event;
  }

  /** Advances one tick with each player's command for this tick (null keeps still). */
  step(cmds: (Command | null)[]) {
    const m = this.match;
    const canMove = m.phase === 'live';
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const c = cmds[i];
      if (!p.alive || !c) continue;
      if (c.reload) this.reload(p);
      // Scope: stays up while the bolt is worked (the view kicks and shakes); a reload drops it.
      const busy = this.time < p.reloadUntil - 1e-9;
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
    if (m.phase === 'live') this.weather.step();
    this.record();
    this.stepBullets();
    if (m.phase === 'live') {
      this.players.forEach((p, i) => {
        if (p.alive && p.y < this.map.killY) this.kill(i, i, 'fall', []);
      });
    }
    this.resolveDeaths();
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
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const h = this.history[i];
      h.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch });
      if (h.length > 40) h.shift();
    }
  }

  /** Pose of a player `ticks` ago (0 = now). */
  poseAt(i: number, ticks: number): Pose {
    const h = this.history[i];
    if (!h?.length) {
      const p = this.players[i];
      return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch };
    }
    return h[Math.max(0, h.length - 1 - Math.min(ticks, h.length - 1))];
  }

  canFire(p: SimPlayer, slack = 0) {
    return p.alive && this.match.phase === 'live' && p.ammo > 0
      && this.time >= p.boltUntil - slack - 1e-9 && (p.reloadUntil === 0 || this.time >= p.reloadUntil - slack);
  }

  /** Validates and fires a shot. Remote players' shots get timing slack for jitter. */
  fire(i: number, req: FireRequest) {
    const p = this.players[i];
    if (!Number.isInteger(req.id) || req.id !== p.lastShot + 1) return false;
    if (!Number.isFinite(req.yaw) || !Number.isFinite(req.pitch) || Math.abs(req.pitch) > 1.6) return false;
    if (!this.canFire(p, this.slack[i] ?? 0)) return false;
    if (p.reloadUntil > 0) { p.ammo = RIFLE.magazine; p.reloadUntil = 0; }
    p.lastShot = req.id;
    p.ammo -= 1;
    p.boltUntil = this.time + RIFLE.boltCycle;
    const cone = spreadFor(p.zoom, Math.hypot(p.vx, p.vz), p.ground);
    const aim = spreadAim(req.yaw, req.pitch, cone, this.seed, i, req.id);
    const origin = eyeOf(p);
    const vel = scale(aimDir(aim.yaw, aim.pitch), RIFLE.muzzleVelocity);
    this.bullets.push({ owner: i, shot: req.id, pos: origin, vel, age: 0, rewind: this.rewind[i] ?? 0, path: [origin] });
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
    const live = this.match.phase === 'live';
    const push = windPush(this.weather.view);
    for (const b of this.bullets) {
      const next = stepBullet(b.pos, b.vel, DT, RIFLE.gravity, push);
      const wall = this.physics.segment(b.pos, next.pos);
      // The first player the segment meets (nearest along it), if any.
      let hit: NonNullable<ReturnType<typeof segmentHit>> | null = null, target = -1;
      if (live) {
        for (let i = 0; i < this.players.length; i++) {
          if (i === b.owner || !this.players[i].alive) continue;
          const pose = this.poseAt(i, b.rewind);
          // Cheap reject: the segment passes far from this player (within half its length
          // plus 2.5 m of its middle covers every point on it).
          const mx = (b.pos.x + next.pos.x) / 2 - pose.x, mz = (b.pos.z + next.pos.z) / 2 - pose.z;
          const reach = Math.hypot(next.pos.x - b.pos.x, next.pos.z - b.pos.z) / 2 + 2.5;
          if (mx * mx + mz * mz > reach * reach) continue;
          const h = segmentHit(b.pos, next.pos, hitboxes(pose));
          if (h && (!hit || h.t < hit.t)) { hit = h; target = i; }
        }
      }
      if (hit && (!wall || hit.t <= wall.t)) {
        const victim = this.players[target];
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

  private deaths: { victim: number; by: number; cause: DeathCause | 'left'; path: Vec3[] }[] = [];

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

  /** This tick's deaths: kill feed, and the round ends when one player (or nobody) is left. */
  private resolveDeaths() {
    const deaths = this.deaths;
    this.deaths = [];
    if (!deaths.length || this.match.phase !== 'live') return;
    const alive = this.players.map((p, i) => (p.alive ? i : -1)).filter(i => i >= 0);
    const counted = deaths.filter(d => d.cause !== 'left') as { victim: number; by: number; cause: DeathCause; path: Vec3[] }[];
    const feed = counted.length ? recordDeaths(this.match, counted, alive, this.names) ?? [] : [];
    counted.forEach((d, k) => {
      this.emit({ kind: 'death', by: d.by, victim: d.victim, cause: d.cause, path: d.path, round: this.match.round, text: feed[k] ?? '' });
    });
    if (counted.length < deaths.length && alive.length <= 1 && this.match.phase === 'live') {
      // Someone left and one player (or nobody) remains.
      if (alive.length === 1) {
        this.match.score[alive[0]] += 1;
        this.match.outcome = null;
        this.match.phase = 'result';
        this.match.timer = ROUND.result;
        this.match.result = `${this.names[alive[0]]} wins the round.`;
      } else recordDraw(this.match, 'Nobody is left. The round is replayed.');
    }
    if (this.match.phase !== 'live') this.bullets = [];
  }

  /** Slots alive right now. */
  alive() {
    return this.players.map((p, i) => (p.alive ? i : -1)).filter(i => i >= 0);
  }

  free() {
    this.physics.free();
  }
}
