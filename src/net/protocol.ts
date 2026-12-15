// Wire format. Packets are compact arrays inside small objects; every field read from the
// other side is validated before use, and anything malformed is dropped whole.
import { NET, PLAYER, RIFLE } from '../shared/constants';
import type { Command, FireRequest, GameEvent, MapChoice, MapId, Phase, PlayerView, RoundView, Vec3 } from '../shared/types';
import { WEATHER_KINDS, type WeatherView } from '../shared/weather';

const PHASES: Phase[] = ['setup', 'countdown', 'live', 'result', 'finished'];
const MAPS: MapId[] = ['skyscrapers', 'jungle', 'desert', 'harbour', 'canyon', 'temple', 'railyard', 'range'];
const CHOICES: MapChoice[] = ['skyscrapers', 'jungle', 'desert', 'harbour', 'canyon', 'temple', 'railyard', 'rotate', 'range'];

const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, limit = 1e7): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit;
const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** Aim angles need finer steps: 1e-5 rad is 1 mm at 100 m. */
const r5 = (n: number) => Math.round(n * 100000) / 100000;
const vec = (v: unknown): v is Vec3 => rec(v) && num(v.x, 1e5) && num(v.y, 1e5) && num(v.z, 1e5);
const pv = (v: Vec3) => ({ x: r3(v.x), y: r3(v.y), z: r3(v.z) });

// ------------------------------------------------------------------ guest → host

export interface CommandPacket {
  t: 'cmd';
  cmds: Command[];
  fires: (FireRequest & { seq: number })[];
  /** Last event id the guest has applied. */
  ack: number;
  /** Host time echoed back, and how long the guest held it (ms), for the round trip. */
  echo: number;
  hold: number;
  /** The guest's rifle skin (index into SKINS). */
  skin?: number;
  /** The guest's scope (index into SCOPES). */
  scope?: number;
}

export function encodeCommands(p: CommandPacket) {
  return {
    t: 'cmd',
    c: p.cmds.map(c => [c.seq, r3(c.moveX), r3(c.moveZ), r5(c.yaw), r5(c.pitch),
      (c.jump ? 1 : 0) | (c.crouch ? 2 : 0) | (c.reload ? 4 : 0) | (c.slide ? 8 : 0), c.zoom]),
    f: p.fires.map(f => [f.id, r5(f.yaw), r5(f.pitch), f.seq]),
    a: p.ack, e: Math.round(p.echo), h: Math.round(p.hold), ...(p.skin ? { s: p.skin } : {}), ...(p.scope ? { sc: p.scope } : {}),
  };
}

export function decodeCommands(v: unknown): CommandPacket | null {
  if (!rec(v) || v.t !== 'cmd' || !Array.isArray(v.c) || v.c.length > 16 || !Array.isArray(v.f) || v.f.length > 8
    || !int(v.a, 0, 2 ** 31) || !num(v.e) || !num(v.h, 60000)) return null;
  const cmds: Command[] = [];
  for (const c of v.c) {
    if (!Array.isArray(c) || c.length !== 7 || !int(c[0], 0, 2 ** 31) || !num(c[1], 1) || !num(c[2], 1)
      || !num(c[3], 1e4) || !num(c[4], 1.6) || !int(c[5], 0, 15) || !int(c[6], 0, 2)) return null;
    cmds.push({ seq: c[0], moveX: c[1], moveZ: c[2], yaw: c[3] % (2 * Math.PI), pitch: c[4],
      jump: (c[5] & 1) > 0, crouch: (c[5] & 2) > 0, reload: (c[5] & 4) > 0, slide: (c[5] & 8) > 0, zoom: c[6] });
  }
  const fires: CommandPacket['fires'] = [];
  for (const f of v.f) {
    if (!Array.isArray(f) || f.length !== 4 || !int(f[0], 1, 1e6) || !num(f[1], 1e4) || !num(f[2], 1.6)
      || !int(f[3], 0, 2 ** 31)) return null;
    fires.push({ id: f[0], yaw: f[1] % (2 * Math.PI), pitch: f[2], seq: f[3] });
  }
  return { t: 'cmd', cmds, fires, ack: v.a, echo: v.e, hold: v.h, skin: int(v.s, 0, 63) ? v.s : 0, scope: int(v.sc, 0, 63) ? v.sc : 0 };
}

// ------------------------------------------------------------------ host → guest

/** Most player slots a match can have (people and bots). */
export const MAX_SLOTS = 32;

export interface Snapshot {
  t: 'snap';
  matchId: number;
  seed: number;
  tick: number;
  /** Per slot: the guest's opaque key ('' for the host and bots), so each guest finds its slot. */
  keys: string[];
  /** Per slot: last command seq and fire id the host has taken from that guest (-1, 0 for others). */
  acks: [number, number][];
  hostTime: number;
  names: string[];
  /** Per slot: rifle skin (index into SKINS). */
  skins?: number[];
  /** Per slot: scope (index into SCOPES). */
  scopes?: number[];
  weather?: WeatherView;
  round: RoundView;
  players: PlayerView[] | null;
  events: GameEvent[];
}

export function encodeSnapshot(s: Snapshot) {
  const r = s.round;
  return {
    t: 'snap', m: s.matchId, sd: s.seed, k: s.tick, ky: s.keys, a: s.acks, ht: Math.round(s.hostTime),
    n: s.names, ...(s.skins ? { sk: s.skins } : {}), ...(s.scopes ? { sc: s.scopes } : {}),
    ...(s.weather ? { w: encodeWeather(s.weather) } : {}),
    r: [r.phase, r.number, r3(r.left), r.map, r.score, r.target, r.choice, r.winner, r.result, r.limit],
    p: s.players?.map(p => [r3(p.x), r3(p.y), r3(p.z), r3(p.vx), r3(p.vy), r3(p.vz), r3(p.yaw), r3(p.pitch),
      (p.crouch ? 1 : 0) | (p.ground ? 2 : 0) | (p.alive ? 4 : 0), p.zoom, p.hp, p.ammo, r3(p.reloadLeft),
      r3(p.boltLeft), p.lastShot, r3(p.slide), r3(p.slideCool)]) ?? null,
    e: s.events.map(e => {
      switch (e.kind) {
        case 'shot': return { ...e, o: pv(e.o), v: pv(e.v), t: r3(e.t) };
        case 'hit': return { ...e, pos: pv(e.pos) };
        case 'death': return { ...e, path: e.path.map(pv) };
        case 'impact': return { ...e, pos: pv(e.pos), normal: pv(e.normal) };
      }
    }),
  };
}

/** Weather as [windX, windZ, kind, strength, kind, strength, …]. */
function encodeWeather(w: WeatherView) {
  return [r3(w.wind.x), r3(w.wind.z), ...w.events.flatMap(e => [WEATHER_KINDS.indexOf(e.kind), r3(e.strength)])];
}

export function decodeWeather(v: unknown): WeatherView | undefined {
  if (!Array.isArray(v) || v.length < 2 || v.length > 2 + 2 * 8 || v.length % 2 || !num(v[0], 100) || !num(v[1], 100)) return undefined;
  const events: WeatherView['events'] = [];
  for (let i = 2; i < v.length; i += 2) {
    if (!int(v[i], 0, WEATHER_KINDS.length - 1) || !num(v[i + 1], 1) || v[i + 1] < 0) return undefined;
    events.push({ kind: WEATHER_KINDS[v[i]], strength: v[i + 1] });
  }
  return { wind: { x: v[0], z: v[1] }, events };
}

const name = (v: unknown) => (typeof v === 'string' ? v.slice(0, 24) : 'Player');

function readEvent(v: unknown): GameEvent | null {
  if (!rec(v) || !int(v.id, 1, 2 ** 31) || typeof v.kind !== 'string') return null;
  const who = (k: string) => int(v[k], 0, MAX_SLOTS - 1);
  switch (v.kind) {
    case 'shot':
      return who('by') && int(v.shot, 1, 1e6) && vec(v.o) && vec(v.v) && num(v.t)
        ? { id: v.id, kind: 'shot', by: v.by as number, shot: v.shot, o: v.o, v: v.v, t: v.t } : null;
    case 'hit':
      return who('by') && who('victim') && typeof v.head === 'boolean' && vec(v.pos) && int(v.hp, 0, PLAYER.health)
        ? { id: v.id, kind: 'hit', by: v.by as number, victim: v.victim as number, head: v.head, pos: v.pos, hp: v.hp } : null;
    case 'death': {
      if (!who('by') || !who('victim') || !['head', 'body', 'fall'].includes(String(v.cause))
        || !Array.isArray(v.path) || v.path.length > 400 || !v.path.every(vec) || !int(v.round, 1, 1e4)) return null;
      return { id: v.id, kind: 'death', by: v.by as number, victim: v.victim as number,
        cause: v.cause as 'head' | 'body' | 'fall', path: v.path as Vec3[], round: v.round,
        text: typeof v.text === 'string' ? v.text.slice(0, 100) : '' };
    }
    case 'impact':
      return vec(v.pos) && vec(v.normal) && typeof v.mat === 'string'
        ? { id: v.id, kind: 'impact', pos: v.pos, normal: v.normal, mat: v.mat.slice(0, 16) } : null;
  }
  return null;
}

function readPlayer(v: unknown): PlayerView | null {
  if (!Array.isArray(v) || v.length !== 17 || !v.slice(0, 8).every(x => num(x, 1e5)) || !int(v[8], 0, 7)
    || !int(v[9], 0, 2) || !int(v[10], 0, PLAYER.health) || !int(v[11], 0, RIFLE.magazine)
    || !num(v[12], 10) || !num(v[13], 10) || !int(v[14], 0, 1e6) || !num(v[15], 5) || !num(v[16], 5)) return null;
  return {
    x: v[0], y: v[1], z: v[2], vx: v[3], vy: v[4], vz: v[5], yaw: v[6], pitch: v[7],
    crouch: (v[8] & 1) > 0, ground: (v[8] & 2) > 0, alive: (v[8] & 4) > 0, zoom: v[9], hp: v[10], ammo: v[11],
    reloadLeft: v[12], boltLeft: v[13], lastShot: v[14], slide: Math.max(0, v[15]), slideCool: Math.max(0, v[16]),
  };
}

export function decodeSnapshot(v: unknown): Snapshot | null {
  if (!rec(v) || v.t !== 'snap' || !int(v.m, 0, 2 ** 31) || !int(v.sd, 0, 2 ** 31) || !int(v.k, 0, 2 ** 31)
    || !num(v.ht) || !Array.isArray(v.n) || v.n.length < 1 || v.n.length > MAX_SLOTS
    || !Array.isArray(v.ky) || v.ky.length !== v.n.length || !v.ky.every(k => typeof k === 'string' && k.length <= 64)
    || !Array.isArray(v.a) || v.a.length !== v.n.length
    || !v.a.every(x => Array.isArray(x) && x.length === 2 && int(x[0], -1, 2 ** 31) && int(x[1], 0, 1e6))
    || !Array.isArray(v.r) || v.r.length !== 10 || !Array.isArray(v.e) || v.e.length > 32) return null;
  const r = v.r;
  const slots = v.n.length;
  if (!PHASES.includes(r[0]) || !int(r[1], 0, 1e4) || !num(r[2], 1000) || !MAPS.includes(r[3])
    || !Array.isArray(r[4]) || r[4].length !== slots || !r[4].every(x => int(x, 0, 99))
    || !int(r[5], 1, 99) || !CHOICES.includes(r[6]) || !int(r[7], -1, slots - 1)
    || typeof r[8] !== 'string' || !num(r[9], 1000)) return null;
  let players: Snapshot['players'] = null;
  if (v.p !== null) {
    if (!Array.isArray(v.p) || v.p.length !== slots) return null;
    players = [];
    for (const raw of v.p) {
      const p = readPlayer(raw);
      if (!p) return null;
      players.push(p);
    }
  }
  const events: GameEvent[] = [];
  for (const e of v.e) {
    const event = readEvent(e);
    if (event && (!('victim' in event) || event.victim < slots) && (!('by' in event) || event.by < slots)) events.push(event);
  }
  return {
    t: 'snap', matchId: v.m, seed: v.sd, tick: v.k, keys: v.ky as string[], acks: v.a as [number, number][], hostTime: v.ht,
    names: v.n.map(name),
    skins: Array.isArray(v.sk) && v.sk.length === v.n.length && v.sk.every((k: unknown) => int(k, 0, 63)) ? v.sk as number[] : undefined,
    scopes: Array.isArray(v.sc) && v.sc.length === v.n.length && v.sc.every((k: unknown) => int(k, 0, 63)) ? v.sc as number[] : undefined,
    weather: decodeWeather(v.w),
    round: { phase: r[0], number: r[1], left: r[2], map: r[3], score: r[4] as number[], target: r[5],
      choice: r[6], winner: r[7], result: String(r[8]).slice(0, 120), limit: r[9] },
    players, events,
  };
}

export const packetFits = (packet: object) => JSON.stringify(packet).length <= NET.maxPacket;
