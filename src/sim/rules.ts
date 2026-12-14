// Match rules: damage, round flow and scoring. No physics here, so they are easy to test.
import { DAMAGE, DT, PLAYER, ROUND } from '../shared/constants';
import { MAP_ROTATION, type DeathCause, type HitGroup, type MapId, type Phase, type Settings } from '../shared/types';

export const damageFor = (group: HitGroup) => (group === 'head' ? DAMAGE.head : DAMAGE.body);

/** Health after a hit. No falloff, no regeneration. */
export function applyHit(hp: number, group: HitGroup) {
  const next = Math.max(0, hp - damageFor(group));
  return { hp: next, dead: next <= 0 };
}

/** Ground and air acceleration ported from Counter-Attack Web (src/sim/rules.ts). */
export function velocity(vx: number, vz: number, dx: number, dz: number, speed: number, ground: boolean) {
  const length = Math.hypot(dx, dz);
  if (length > 1) { dx /= length; dz /= length; }
  if (ground) {
    const v = Math.hypot(vx, vz);
    const factor = v ? Math.max(0, 1 - (Math.max(v, 80 * 0.0254) * 5.2 * DT) / v) : 0;
    vx *= factor;
    vz *= factor;
  }
  const room = (ground ? speed : Math.min(speed, 30 * 0.0254)) - (vx * dx + vz * dz);
  const accel = Math.max(0, Math.min(room, (ground ? 5.5 : 12) * speed * DT));
  return [vx + dx * accel, vz + dz * accel] as const;
}

export const moveSpeed = (zoom: number, crouch: boolean) =>
  (zoom > 0 ? PLAYER.scopedSpeed : PLAYER.runSpeed) * (crouch ? PLAYER.crouchFactor : 1);

/** Round length: two minutes for a duel, more with more players (up to four minutes). */
export const roundLimit = (players: number) => Math.min(240, ROUND.limit + 15 * Math.max(0, players - 2));

export interface MatchState {
  phase: Phase;
  round: number;
  /** Seconds left in this phase. */
  timer: number;
  /** Rounds won, per player slot. */
  score: number[];
  target: number;
  settings: Settings;
  map: MapId;
  /** Slots playing this round (spawned); absent slots sit out. */
  present: boolean[];
  /** Live-phase length this round. */
  limit: number;
  winner: number;
  result: string;
  /** The round-ending death: who died, by whom and how (null for a draw). */
  outcome: { victim: number; by: number; cause: DeathCause } | null;
}

export function mapForRound(settings: Settings, round: number): MapId {
  return settings.map === 'rotate' ? MAP_ROTATION[(round - 1) % MAP_ROTATION.length] : settings.map;
}

export function newMatch(settings: Settings, players: number): MatchState {
  return {
    phase: 'countdown', round: 1, timer: ROUND.countdown, score: Array(players).fill(0), target: settings.target,
    settings, map: mapForRound(settings, 1), present: Array(players).fill(true), limit: roundLimit(players),
    winner: -1, result: '', outcome: null,
  };
}

const how = (cause: DeathCause) => (cause === 'head' ? 'head shot' : cause === 'fall' ? 'a fall' : 'body shots');

/**
 * Deaths on one tick, in the live phase. Free-for-all: the last player standing wins the
 * round. `alive` is who is still up after these deaths. Returns the kill-feed lines, or null
 * if the round was already decided.
 */
export function recordDeaths(m: MatchState, deaths: { victim: number; by: number; cause: DeathCause }[], alive: number[], names: string[]) {
  if (m.phase !== 'live' || m.outcome) return null;
  const feed = deaths.map(d => d.cause === 'fall' || d.by === d.victim ? `${names[d.victim]} fell` : `${names[d.by]} got ${names[d.victim]} (${how(d.cause)})`);
  if (alive.length > 1) return feed;
  m.phase = 'result';
  m.timer = ROUND.result;
  if (alive.length === 0) {
    m.outcome = null;
    m.result = deaths.length > 1 ? 'The last players went down together. The round is replayed.' : 'Nobody is left. The round is replayed.';
    return feed;
  }
  const winner = alive[0];
  const last = deaths[deaths.length - 1];
  m.outcome = { victim: last.victim, by: last.by, cause: last.cause };
  m.score[winner] += 1;
  m.result = last.cause === 'fall' && last.by !== winner
    ? `${names[last.victim]} fell. Round to ${names[winner]}.`
    : `${names[winner]} wins the round (${how(last.cause)}).`;
  return feed;
}

/** Nobody won the round (time ran out, or everyone fell together): it is replayed. */
export function recordDraw(m: MatchState, reason: string) {
  if (m.phase !== 'live') return false;
  m.outcome = null;
  m.phase = 'result';
  m.timer = ROUND.result;
  m.result = reason;
  return true;
}

export type Transition = 'live' | 'next' | 'finished' | 'draw' | null;

/** Advances timers. Returns the transition that happened this step, if any. */
export function advance(m: MatchState, dt: number): Transition {
  if (m.phase === 'setup' || m.phase === 'finished') return null;
  m.timer -= dt;
  if (m.timer > 1e-9) return null;
  if (m.phase === 'countdown') {
    m.phase = 'live';
    m.timer = m.limit;
    return 'live';
  }
  if (m.phase === 'live') {
    const minutes = Math.round((m.limit / 60) * 10) / 10;
    recordDraw(m, `${minutes === 2 ? 'Two minutes' : minutes + ' minutes'} without a winner. The round is replayed.`);
    return 'draw';
  }
  // Result phase over.
  const leader = m.score.findIndex(s => s >= m.target);
  if (leader >= 0) {
    m.phase = 'finished';
    m.winner = leader;
    m.timer = 0;
    return 'finished';
  }
  m.round += 1;
  m.map = mapForRound(m.settings, m.round);
  m.phase = 'countdown';
  m.timer = ROUND.countdown;
  m.outcome = null;
  m.result = '';
  return 'next';
}
