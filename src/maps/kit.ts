// Helpers for writing maps as one half that is turned 180° about the centre for the other,
// so both sides are identical.
import type { FiringSpot, Mat, Plant, Ramp, Solid } from './types';

export const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat, extra: Partial<Solid> = {}): Solid =>
  ({ x, y, z, w, h, d, mat, ...extra });

export const cyl = (x: number, y: number, z: number, diameter: number, h: number, mat: Mat, extra: Partial<Solid> = {}): Solid =>
  ({ kind: 'cyl', x, y, z, w: diameter, h, d: diameter, mat, ...extra });

export const ramp = (x: number, y: number, z: number, w: number, h: number, d: number, up: Ramp['up'], mat: Mat, color?: number): Ramp =>
  ({ x, y, z, w, h, d, up, mat, color });

const turn: Record<Ramp['up'], Ramp['up']> = { N: 'S', S: 'N', E: 'W', W: 'E' };

/** The same piece turned 180° about the map centre. */
export const mirrorSolid = (s: Solid): Solid => ({ ...s, x: -s.x, z: -s.z, rot: s.rot ? s.rot + Math.PI : s.rot });
export const mirrorRamp = (r: Ramp): Ramp => ({ ...r, x: -r.x, z: -r.z, up: turn[r.up] });
export const mirrorPlant = (p: Plant): Plant => ({ ...p, x: -p.x, z: -p.z });
export const mirrorSpot = (f: FiringSpot): FiringSpot => ({ ...f, x: -f.x, z: -f.z, side: (1 - f.side) as 0 | 1 });

export function symmetric<T>(half: T[], mirror: (t: T) => T) {
  return [...half, ...half.map(mirror)];
}

/** Small deterministic random source for scattering plants and props. */
export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Invisible walls around the play space. */
export function boundary(width: number, depth: number, height: number, bottom = -5): Solid[] {
  const t = 2;
  return [
    box(0, bottom, -depth / 2 - t / 2, width + 2 * t, height, t, 'invisible'),
    box(0, bottom, depth / 2 + t / 2, width + 2 * t, height, t, 'invisible'),
    box(-width / 2 - t / 2, bottom, 0, t, height, depth, 'invisible'),
    box(width / 2 + t / 2, bottom, 0, t, height, depth, 'invisible'),
  ];
}
