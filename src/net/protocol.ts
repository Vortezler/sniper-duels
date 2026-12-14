// Wire format. Packets are compact arrays inside small objects; every field read from the
// other side is validated before use, and anything malformed is dropped whole.
import { NET, PLAYER, RIFLE } from '../shared/constants';
import type { Command, FireRequest, GameEvent, MapChoice, MapId, Phase, PlayerView, RoundView, Vec3 } from '../shared/types';

const PHASES: Phase[] = ['setup', 'countdown', 'live', 'result', 'finished'];
const MAPS: MapId[] = ['skyscrapers', 'jungle', 'desert', 'range'];
const CHOICES: MapChoice[] = ['skyscrapers', 'jungle', 'desert', 'rotate', 'range'];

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
}

export function encodeCommands(p: CommandPacket) {
  return {
    t: 'cmd',
    c: p.cmds.map(c => [c.seq, r3(c.moveX), r3(c.moveZ), r5(c.yaw), r5(c.pitch),
      (c.jump ? 1 : 0) | (c.crouch ? 2 : 0) | (c.reload ? 4 : 0), c.zoom]),
    f: p.fires.map(f => [f.id, r5(f.yaw), r5(f.pitch), f.seq]),
    a: p.ack, e: Math.round(p.echo), h: Math.round(p.hold),
  };
}

export function decodeCommands(v: unknown): CommandPacket | null {
  if (!rec(v) || v.t !== 'cmd' || !Array.isArray(v.c) || v.c.length > 16 || !Array.isArray(v.f) || v.f.length > 8
    || !int(v.a, 0, 2 ** 31) || !num(v.e) || !num(v.h, 60000)) return null;
  const cmds: Command[] = [];
  for (const c of v.c) {
    if (!Array.isArray(c) || c.length !== 7 || !int(c[0], 0, 2 ** 31) || !num(c[1], 1) || !num(c[2], 1)
      || !num(c[3], 1e4) || !num(c[4], 1.6) || !int(c[5], 0, 7) || !int(c[6], 0, 2)) return null;
    cmds.push({ seq: c[0], moveX: c[1], moveZ: c[2], yaw: c[3] % (2 * Math.PI), pitch: c[4],
      jump: (c[5] & 1) > 0, crouch: (c[5] & 2) > 0, reload: (c[5] & 4) > 0, zoom: c[6] });
  }
  const fires: CommandPacket['fires'] = [];
  for (const f of v.f) {
    if (!Array.isArray(f) || f.length !== 4 || !int(f[0], 1, 1e6) || !num(f[1], 1e4) || !num(f[2], 1.6)
      || !int(f[3], 0, 2 ** 31)) return null;
    fires.push({ id: f[0], yaw: f[1] % (2 * Math.PI), pitch: f[2], seq: f[3] });
  }
  return { t: 'cmd', cmds, fires, ack: v.a, echo: v.e, hold: v.h };
}

// ------------------------------------------------------------------ host → guest

export interface Snapshot {
  t: 'snap';
  matchId: number;
  seed: number;
  tick: number;
  ackSeq: number;
  ackFire: number;
  hostTime: number;
  names: [string, string];
  round: RoundView;
  players: [PlayerView, PlayerView] | null;
  events: GameEvent[];
}

export function encodeSnapshot(s: Snapshot) {
  const r = s.round;
  return {
    t: 'snap', m: s.matchId, sd: s.seed, k: s.tick, q: s.ackSeq, fa: s.ackFire, ht: Math.round(s.hostTime),
    n: s.names,
    r: [r.phase, r.number, r3(r.left), r.map, r.swap, r.score[0], r.score[1], r.target, r.choice, r.winner, r.result],
    p: s.players?.map(p => [r3(p.x), r3(p.y), r3(p.z), r3(p.vx), r3(p.vy), r3(p.vz), r3(p.yaw), r3(p.pitch),
      (p.crouch ? 1 : 0) | (p.ground ? 2 : 0) | (p.alive ? 4 : 0), p.zoom, p.hp, p.ammo, r3(p.reloadLeft),
      r3(p.boltLeft), p.lastShot]) ?? null,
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

const name = (v: unknown) => (typeof v === 'string' ? v.slice(0, 24) : 'Player');

function readEvent(v: unknown): GameEvent | null {
  if (!rec(v) || !int(v.id, 1, 2 ** 31) || typeof v.kind !== 'string') return null;
  const who = (k: string) => int(v[k], 0, 1);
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
        cause: v.cause as 'head' | 'body' | 'fall', path: v.path as Vec3[], round: v.round };
    }
    case 'impact':
      return vec(v.pos) && vec(v.normal) && typeof v.mat === 'string'
        ? { id: v.id, kind: 'impact', pos: v.pos, normal: v.normal, mat: v.mat.slice(0, 16) } : null;
  }
  return null;
}

function readPlayer(v: unknown): PlayerView | null {
  if (!Array.isArray(v) || v.length !== 15 || !v.slice(0, 8).every(x => num(x, 1e5)) || !int(v[8], 0, 7)
    || !int(v[9], 0, 2) || !int(v[10], 0, PLAYER.health) || !int(v[11], 0, RIFLE.magazine)
    || !num(v[12], 10) || !num(v[13], 10) || !int(v[14], 0, 1e6)) return null;
  return {
    x: v[0], y: v[1], z: v[2], vx: v[3], vy: v[4], vz: v[5], yaw: v[6], pitch: v[7],
    crouch: (v[8] & 1) > 0, ground: (v[8] & 2) > 0, alive: (v[8] & 4) > 0, zoom: v[9], hp: v[10], ammo: v[11],
    reloadLeft: v[12], boltLeft: v[13], lastShot: v[14],
  };
}

export function decodeSnapshot(v: unknown): Snapshot | null {
  if (!rec(v) || v.t !== 'snap' || !int(v.m, 0, 2 ** 31) || !int(v.sd, 0, 2 ** 31) || !int(v.k, 0, 2 ** 31)
    || !int(v.q, -1, 2 ** 31) || !int(v.fa, 0, 1e6) || !num(v.ht) || !Array.isArray(v.n) || v.n.length !== 2
    || !Array.isArray(v.r) || v.r.length !== 11 || !Array.isArray(v.e) || v.e.length > 32) return null;
  const r = v.r;
  if (!PHASES.includes(r[0]) || !int(r[1], 0, 1e4) || !num(r[2], 1000) || !MAPS.includes(r[3]) || !int(r[4], 0, 1)
    || !int(r[5], 0, 99) || !int(r[6], 0, 99) || !int(r[7], 1, 99) || !CHOICES.includes(r[8]) || !int(r[9], -1, 1)
    || typeof r[10] !== 'string') return null;
  let players: Snapshot['players'] = null;
  if (v.p !== null) {
    if (!Array.isArray(v.p) || v.p.length !== 2) return null;
    const a = readPlayer(v.p[0]), b = readPlayer(v.p[1]);
    if (!a || !b) return null;
    players = [a, b];
  }
  const events: GameEvent[] = [];
  for (const e of v.e) {
    const event = readEvent(e);
    if (event) events.push(event);
  }
  return {
    t: 'snap', matchId: v.m, seed: v.sd, tick: v.k, ackSeq: v.q, ackFire: v.fa, hostTime: v.ht,
    names: [name(v.n[0]), name(v.n[1])],
    round: { phase: r[0], number: r[1], left: r[2], map: r[3], swap: r[4], score: [r[5], r[6]], target: r[7],
      choice: r[8], winner: r[9], result: String(r[10]).slice(0, 120) },
    players, events,
  };
}

export const packetFits = (packet: object) => JSON.stringify(packet).length <= NET.maxPacket;
