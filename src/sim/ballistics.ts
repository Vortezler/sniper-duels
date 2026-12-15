// Bullet flight, spread and hit tests. Pure functions: no Rapier, no DOM, so the host,
// the guest's visual trails, the reticle and the tests all share them.
import { DEG, PLAYER, RIFLE } from '../shared/constants';
import type { HitGroup, Vec3 } from '../shared/types';

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3, s = 1): Vec3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
export const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
});

/** Look direction. Yaw 0 faces -z, positive yaw turns right (toward +x), positive pitch looks up. */
export function aimDir(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** Exact step under constant gravity and an optional push (wind, horizontal). */
export function stepBullet(pos: Vec3, vel: Vec3, dt: number, g: number = RIFLE.gravity, push?: Vec3) {
  const ax = push?.x ?? 0, az = push?.z ?? 0, ay = (push?.y ?? 0) - g;
  const h = 0.5 * dt * dt;
  return {
    pos: { x: pos.x + vel.x * dt + ax * h, y: pos.y + vel.y * dt + ay * h, z: pos.z + vel.z * dt + az * h },
    vel: { x: vel.x + ax * dt, y: vel.y + ay * dt, z: vel.z + az * dt },
  };
}

/** Time of flight and drop below the bore line for a level shot at a horizontal distance. */
export function levelShot(distance: number, v: number = RIFLE.muzzleVelocity, g: number = RIFLE.gravity) {
  const time = distance / v;
  return { time, drop: 0.5 * g * time * time };
}

/**
 * Elevation needed to hit a target at the same height `distance` metres away. A target
 * there appears this far below the reticle centre when aiming dead on; it is where the
 * drop marks go.
 */
export function holdAngle(distance: number, v: number = RIFLE.muzzleVelocity, g: number = RIFLE.gravity) {
  return 0.5 * Math.asin(Math.min(1, (g * distance) / (v * v)));
}

/** Spread cone half-angle for the shooter's state. Scoped, still and grounded is exact. */
export function spreadFor(zoom: number, horizontalSpeed: number, ground: boolean) {
  let cone = zoom > 0 ? 0 : RIFLE.hipSpread;
  if (horizontalSpeed > RIFLE.stillSpeed) cone += RIFLE.moveSpread * Math.min(1, horizontalSpeed / PLAYER.runSpeed);
  if (!ground) cone += RIFLE.airSpread;
  return cone;
}

/** Small deterministic hash to [0, 1): both peers derive the same spread for a shot. */
export function hash01(...parts: number[]) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    h ^= part | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

/** Applies a uniform-in-disc spread offset to an aim. */
export function spreadAim(yaw: number, pitch: number, cone: number, seed: number, player: number, shot: number) {
  if (cone <= 0) return { yaw, pitch };
  const r = cone * Math.sqrt(hash01(seed, player, shot, 1));
  const a = 2 * Math.PI * hash01(seed, player, shot, 2);
  const p = Math.max(-1.5, Math.min(1.5, pitch + r * Math.sin(a)));
  return { yaw: yaw + (r * Math.cos(a)) / Math.max(0.2, Math.cos(pitch)), pitch: p };
}

// ---------------------------------------------------------------- hitboxes

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
}

export type Shape =
  | { group: HitGroup; part: string; kind: 'sphere'; c: Vec3; r: number }
  | { group: HitGroup; part: string; kind: 'capsule'; a: Vec3; b: Vec3; r: number };

/** Body layout in the player's local frame (x right, y up, z forward), standing. */
export const BODY = {
  head: { c: v3(0, 1.62, 0.02), r: 0.15 },
  torso: { a: v3(0, 0.98, 0), b: v3(0, 1.34, 0), r: 0.21 },
  legL: { a: v3(-0.11, 0.12, 0), b: v3(-0.11, 0.84, 0), r: 0.1 },
  legR: { a: v3(0.11, 0.12, 0), b: v3(0.11, 0.84, 0), r: 0.1 },
  /** Arms run from the shoulder to the hands on the rifle; they pitch with the aim. */
  armL: { a: v3(-0.2, 1.38, 0), b: v3(-0.03, 1.34, 0.55), r: 0.065 },
  armR: { a: v3(0.2, 1.38, 0), b: v3(0.09, 1.3, 0.22), r: 0.065 },
  shoulderY: 1.38,
} as const;
export const CROUCH_SCALE = PLAYER.eyeCrouch / PLAYER.eyeStand;

/** Local (x right, y up, z forward) to world, for a pose. Arms also pitch about the shoulder. */
export function poseTransform(pose: Pose) {
  const s = pose.crouch ? CROUCH_SCALE : 1;
  const fx = Math.sin(pose.yaw), fz = -Math.cos(pose.yaw);
  const rx = Math.cos(pose.yaw), rz = Math.sin(pose.yaw);
  const toWorld = (p: Vec3, pitched = false): Vec3 => {
    let ly = p.y, lz = p.z;
    if (pitched) {
      const dy = p.y - BODY.shoulderY, c = Math.cos(pose.pitch), sn = Math.sin(pose.pitch);
      ly = BODY.shoulderY + dy * c + p.z * sn;
      lz = -dy * sn + p.z * c;
    }
    return { x: pose.x + rx * p.x + fx * lz, y: pose.y + ly * s, z: pose.z + rz * p.x + fz * lz };
  };
  return toWorld;
}

export function hitboxes(pose: Pose): Shape[] {
  const w = poseTransform(pose);
  const cap = (part: keyof typeof BODY, pitched = false): Shape => {
    const d = BODY[part] as { a: Vec3; b: Vec3; r: number };
    return { group: 'body', part, kind: 'capsule', a: w(d.a, pitched), b: w(d.b, pitched), r: d.r };
  };
  return [
    { group: 'head', part: 'head', kind: 'sphere', c: w(BODY.head.c), r: BODY.head.r },
    cap('torso'), cap('legL'), cap('legR'), cap('armL', true), cap('armR', true),
  ];
}

/** Distance along a unit ray to a sphere, or -1. Origin inside counts as 0. */
export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number) {
  const oc = sub(o, c);
  const cc = dot(oc, oc) - r * r;
  if (cc <= 0) return 0;
  const b = dot(oc, d);
  const h = b * b - cc;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : -1;
}

/** Distance along a unit ray to a capsule (after Inigo Quilez), or -1. Inside counts as 0. */
export function rayCapsule(o: Vec3, d: Vec3, pa: Vec3, pb: Vec3, r: number) {
  const ba = sub(pb, pa), oa = sub(o, pa);
  const baba = dot(ba, ba), bard = dot(ba, d), baoa = dot(ba, oa), rdoa = dot(d, oa), oaoa = dot(oa, oa);
  // Inside?
  const k = baba > 0 ? Math.max(0, Math.min(1, baoa / baba)) : 0;
  if (len(sub(oa, scale(ba, k))) <= r) return 0;
  const a = baba - bard * bard;
  const b = baba * rdoa - baoa * bard;
  const c = baba * oaoa - baoa * baoa - r * r * baba;
  if (a > 1e-9) {
    const h = b * b - a * c;
    if (h < 0) return -1;
    const t = (-b - Math.sqrt(h)) / a;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 ? t : -1;
  }
  // Caps.
  const t1 = raySphere(o, d, pa, r), t2 = raySphere(o, d, pb, r);
  if (t1 < 0) return t2;
  if (t2 < 0) return t1;
  return Math.min(t1, t2);
}

/** Earliest hit of the segment a→b on a set of shapes: fraction along it and the group. */
export function segmentHit(a: Vec3, b: Vec3, shapes: Shape[]) {
  const seg = sub(b, a);
  const length = len(seg);
  if (length <= 0) return null;
  const d = scale(seg, 1 / length);
  let best: { t: number; group: HitGroup; part: string } | null = null;
  for (const s of shapes) {
    const t = s.kind === 'sphere' ? raySphere(a, d, s.c, s.r) : rayCapsule(a, d, s.a, s.b, s.r);
    if (t < 0 || t > length) continue;
    // A head shot wins a tie with the arm in front of it only when it is truly first.
    if (!best || t < best.t * length) best = { t: t / length, group: s.group, part: s.part };
  }
  return best;
}

/** Closest approach of the segment a→b to point p, and the fraction where it happens. */
export function closestOnSegment(a: Vec3, b: Vec3, p: Vec3) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  const q = add(a, ab, t);
  return { t, distance: dist(q, p), point: q };
}

/** Angle in radians between a scope's aim and the direction to a viewer. */
export function angleTo(from: Vec3, aim: Vec3, to: Vec3) {
  const d = sub(to, from);
  const l = len(d) * len(aim);
  if (l <= 0) return Math.PI;
  return Math.acos(Math.max(-1, Math.min(1, dot(d, aim) / l)));
}

export const toDegrees = (r: number) => r / DEG;
