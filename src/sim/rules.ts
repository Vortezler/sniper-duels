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

export interface MatchState {
  phase: Phase;
  round: number;
  /** Seconds left in this phase. */
  timer: number;
  score: [number, number];
  target: number;
  settings: Settings;
  map: MapId;
  /** 0: player 0 uses spawn A. 1: swapped. */
  swap: number;
  winner: number;
  result: string;
  /** Kills recorded this round: who died, by whom and how. */
  outcome: { victim: number; by: number; cause: DeathCause } | null;
}

export function mapForRound(settings: Settings, round: number): MapId {
  return settings.map === 'rotate' ? MAP_ROTATION[(round - 1) % MAP_ROTATION.length] : settings.map;
}

export function newMatch(settings: Settings): MatchState {
  return {
    phase: 'countdown', round: 1, timer: ROUND.countdown, score: [0, 0], target: settings.target,
    settings, map: mapForRound(settings, 1), swap: 0, winner: -1, result: '', outcome: null,
  };
}

/** A death during the live phase ends the round. Returns false if the round was already decided. */
export function recordDeath(m: MatchState, victim: number, by: number, cause: DeathCause, names: string[]) {
  if (m.phase !== 'live' || m.outcome) return false;
  const scorer = 1 - victim;
  m.outcome = { victim, by, cause };
  m.score[scorer] += 1;
  m.phase = 'result';
  m.timer = ROUND.result;
  const how = cause === 'head' ? 'head shot' : cause === 'fall' ? 'fell' : 'body shots';
  m.result = cause === 'fall' ? `${names[victim]} fell. Point to ${names[scorer]}.` : `${names[scorer]} wins the round (${how}).`;
  return true;
}

/** Both players died on the same tick: replay the round. */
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
    m.timer = ROUND.limit;
    return 'live';
  }
  if (m.phase === 'live') {
    recordDraw(m, 'Two minutes without a kill. The round is replayed.');
    return 'draw';
  }
  // Result phase over.
  const leader = m.score[0] >= m.target ? 0 : m.score[1] >= m.target ? 1 : -1;
  if (leader >= 0) {
    m.phase = 'finished';
    m.winner = leader;
    m.timer = 0;
    return 'finished';
  }
  m.round += 1;
  m.swap = 1 - m.swap;
  m.map = mapForRound(m.settings, m.round);
  m.phase = 'countdown';
  m.timer = ROUND.countdown;
  m.outcome = null;
  m.result = '';
  return 'next';
}
