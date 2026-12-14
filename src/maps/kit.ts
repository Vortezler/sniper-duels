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
export const mirrorSolid = (s: Solid): Solid => ({ ...s, x: -s.x, z: -s.z, rot: s.rot || s.tilt ? (s.rot ?? 0) + Math.PI : s.rot });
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

// ------------------------------------------------------------------ structures

/** A straight walkway whose top surface runs from (x1, y1, z1) to (x2, y2, z2). */
export function walk(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, width = 1.6, mat: Mat = 'metal', thick = 0.35, color?: number): Solid {
  const dx = x2 - x1, dz = z2 - z1, dy = y2 - y1;
  const flat = Math.hypot(dx, dz);
  const length = Math.hypot(flat, dy);
  return {
    x: (x1 + x2) / 2, y: (y1 + y2) / 2 - thick, z: (z1 + z2) / 2, w: width, h: thick, d: length,
    rot: Math.atan2(dx, dz), tilt: -Math.atan2(dy, flat), mat, color,
  };
}

/** A tower block: facade body up to the roof, with a gravel roof on top at height h. */
export function tower(x: number, z: number, w: number, d: number, h: number, color?: number): Solid[] {
  return [
    box(x, 0, z, w, h - 0.3, d, 'facade', { color }),
    box(x, h - 0.3, z, w + 0.2, 0.3, d + 0.2, 'roof'),
  ];
}

export const acUnit = (x: number, y: number, z: number, rot = 0): Solid[] => [
  box(x, y, z, 2.2, 1.3, 1.4, 'metal', { rot, color: 0xd8dde0 }),
  cyl(x, y + 1.3, z, 0.9, 0.12, 'metal', { color: 0x777c80 }),
];

export const waterTank = (x: number, y: number, z: number): Solid[] => [
  box(x, y, z, 3.6, 0.7, 3.6, 'concrete'),
  cyl(x, y + 0.7, z, 3.2, 3.4, 'wood', { color: 0x9a7b58 }),
  cyl(x, y + 4.1, z, 3.4, 0.35, 'metal', { color: 0x5d6064 }),
];

export const hut = (x: number, y: number, z: number, w: number, d: number, h = 2.8): Solid[] => [
  box(x, y, z, w, h, d, 'concrete', { color: 0xc8c2b8 }),
  box(x, y + h, z, w + 0.3, 0.2, d + 0.3, 'metal', { color: 0x6c6f72 }),
];

type Gap = { at: number; width: number; bottom: number; top: number };

/**
 * A straight wall from (x, z) running `length` metres along +x ('x') or +z ('z'), with
 * openings. `at` is the opening's centre along the wall.
 */
export function wall(x: number, y: number, z: number, along: 'x' | 'z', length: number, thick: number, height: number, mat: Mat, gaps: Gap[] = [], color?: number): Solid[] {
  const out: Solid[] = [];
  const piece = (from: number, to: number, bottom: number, top: number) => {
    if (to - from < 0.01 || top - bottom < 0.01) return;
    const mid = (from + to) / 2, len = to - from;
    out.push(along === 'x'
      ? box(x + mid, y + bottom, z, len, top - bottom, thick, mat, { color })
      : box(x, y + bottom, z + mid, thick, top - bottom, len, mat, { color }));
  };
  const sorted = [...gaps].sort((a, b) => a.at - b.at);
  let cursor = 0;
  for (const g of sorted) {
    const a = g.at - g.width / 2, b = g.at + g.width / 2;
    piece(cursor, a, 0, height);
    piece(a, b, 0, g.bottom);
    piece(a, b, g.top, height);
    cursor = b;
  }
  piece(cursor, length, 0, height);
  return out;
}

export type Side = 'n' | 's' | 'e' | 'w';

/**
 * A room: four walls on a floor, a door on one side and windows on the others, and a flat
 * roof slab. `x, z` is the centre. Used for cabins and houses.
 */
export function room(x: number, z: number, w: number, d: number, opts: {
  y?: number; height?: number; thick?: number; wallMat: Mat; roofMat: Mat; floorMat?: Mat; door: Side;
  windows?: Side[]; windowBottom?: number; overhang?: number; color?: number; roofColor?: number; doorWidth?: number; door2?: Side;
}): Solid[] {
  const y = opts.y ?? 0, h = opts.height ?? 2.8, t = opts.thick ?? 0.25;
  const x0 = x - w / 2, z0 = z - d / 2;
  const doorGap = (len: number): Gap => ({ at: len / 2, width: opts.doorWidth ?? 1.3, bottom: 0, top: 2.15 });
  const winGap = (len: number): Gap[] => {
    const wb = opts.windowBottom ?? 1.05;
    return len > 7 ? [{ at: len * 0.28, width: 1.1, bottom: wb, top: wb + 0.85 }, { at: len * 0.72, width: 1.1, bottom: wb, top: wb + 0.85 }]
      : [{ at: len / 2, width: 1.1, bottom: wb, top: wb + 0.85 }];
  };
  const gapsFor = (side: Side, len: number) => side === opts.door || side === opts.door2 ? [doorGap(len)] : opts.windows?.includes(side) ? winGap(len) : [];
  const out: Solid[] = [
    ...wall(x0, y, z0 + t / 2, 'x', w, t, h, opts.wallMat, gapsFor('n', w), opts.color),
    ...wall(x0, y, z0 + d - t / 2, 'x', w, t, h, opts.wallMat, gapsFor('s', w), opts.color),
    ...wall(x0 + t / 2, y, z0 + t, 'z', d - 2 * t, t, h, opts.wallMat, gapsFor('w', d - 2 * t), opts.color),
    ...wall(x0 + w - t / 2, y, z0 + t, 'z', d - 2 * t, t, h, opts.wallMat, gapsFor('e', d - 2 * t), opts.color),
  ];
  const o = opts.overhang ?? 0.3;
  out.push(box(x, y + h, z, w + 2 * o, 0.25, d + 2 * o, opts.roofMat, { color: opts.roofColor }));
  if (opts.floorMat) out.push(box(x, y, z, w - 2 * t, 0.12, d - 2 * t, opts.floorMat));
  return out;
}

/** A tree: a solid trunk (blocks bullets and movement) and a crown of leaves (blocks only sight). */
export function tree(x: number, z: number, s: number, y = 0, color?: number): { solid: Solid; plant: Plant } {
  const trunk = Math.max(0.35, Math.min(1.1, s * 0.07));
  return {
    solid: cyl(x, y - 0.3, z, trunk, s * 0.78 + 0.3, 'bark'),
    plant: { kind: 'tree', x, y, z, s, color },
  };
}

export const palm = (x: number, z: number, s: number, y = 0): { solid: Solid; plant: Plant } => ({
  solid: cyl(x, y - 0.3, z, 0.4, s * 0.95 + 0.3, 'bark', { color: 0xb89a76 }),
  plant: { kind: 'palm', x, y, z, s },
});

/** A fallen log lying along `rot` (0 = along z). */
export const log = (x: number, y: number, z: number, length: number, diameter: number, rot: number): Solid =>
  ({ kind: 'cyl', x, y: y + diameter / 2 - length / 2, z, w: diameter, h: length, d: diameter, rot, tilt: Math.PI / 2, mat: 'bark' });

export type Rect = { x: number; z: number; w: number; d: number; h: number };

/**
 * A walkway between two flat tops (roofs, platforms): the line from (x1, z1) inside `a` to
 * (x2, z2) inside `b` is cut where it leaves `a` and enters `b`, so the walkway meets each
 * top flush at its edge with no lip to step over. Throws if it would be too steep to walk.
 */
export function span(a: Rect, x1: number, z1: number, b: Rect, x2: number, z2: number, width = 1.6, mat: Mat = 'metal', color?: number): Solid {
  const dx = x2 - x1, dz = z2 - z1;
  const slab = (r: Rect) => {
    let lo = -Infinity, hi = Infinity;
    for (const [o, d, c, half] of [[x1, dx, r.x, r.w / 2], [z1, dz, r.z, r.d / 2]] as const) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(o - c) > half) return null; continue; }
      const t1 = (c - half - o) / d, t2 = (c + half - o) / d;
      lo = Math.max(lo, Math.min(t1, t2));
      hi = Math.min(hi, Math.max(t1, t2));
    }
    return lo <= hi ? [lo, hi] : null;
  };
  const sa = slab(a), sb = slab(b);
  if (!sa || !sb) throw new Error(`span: endpoints not inside their tops (${x1}, ${z1}) → (${x2}, ${z2})`);
  const pad = 0.02 / Math.hypot(dx, dz);
  const t1 = sa[1] - pad, t2 = sb[0] + pad;
  const p1 = { x: x1 + dx * t1, z: z1 + dz * t1 }, p2 = { x: x1 + dx * t2, z: z1 + dz * t2 };
  const flat = Math.hypot(p2.x - p1.x, p2.z - p1.z);
  const angle = (Math.atan2(Math.abs(b.h - a.h), flat) * 180) / Math.PI;
  if (angle > 38) throw new Error(`span: ${angle.toFixed(1)}° is too steep (${x1}, ${z1}) → (${x2}, ${z2})`);
  return walk(p1.x, a.h, p1.z, p2.x, b.h, p2.z, width, mat, 0.35, color);
}

/**
 * A solid block building (no inside) with a flat roof at `y + h` and an outside stair ramp
 * along one side, up to the roof. The stair ends at the east (n/s sides) or south (e/w sides)
 * end of that side, beside the roof, so a player steps across onto it. An optional parapet
 * runs along the side opposite the stair.
 */
export function stairBlock(x: number, z: number, w: number, d: number, h: number, mat: Mat, stair: Side, opts: {
  y?: number; color?: number; roof?: Mat; roofColor?: number; parapet?: number; stairMat?: Mat; stairColor?: number;
} = {}): { solids: Solid[]; ramps: Ramp[] } {
  const y = opts.y ?? 0;
  const solids: Solid[] = [
    box(x, y, z, w, h - 0.25, d, mat, { color: opts.color }),
    box(x, y + h - 0.25, z, w + 0.2, 0.25, d + 0.2, opts.roof ?? mat, { color: opts.roofColor ?? opts.color }),
  ];
  const along = stair === 'n' || stair === 's' ? w : d;
  const run = Math.min(along - 0.4, h * 1.8);
  if (h / run > 0.62) throw new Error(`stairBlock: stair too steep at (${x}, ${z})`);
  const sm = opts.stairMat ?? mat, sc = opts.stairColor ?? opts.color;
  const ramps: Ramp[] = [];
  if (stair === 'n' || stair === 's') {
    const rz = stair === 'n' ? z - d / 2 - 0.1 - 0.75 : z + d / 2 + 0.1 + 0.75;
    ramps.push(ramp(x + w / 2 - run / 2, y, rz, run, h, 1.5, 'E', sm, sc));
  } else {
    const rx = stair === 'w' ? x - w / 2 - 0.1 - 0.75 : x + w / 2 + 0.1 + 0.75;
    ramps.push(ramp(rx, y, z + d / 2 - run / 2, 1.5, h, run, 'S', sm, sc));
  }
  const p = opts.parapet;
  if (p) {
    const t = 0.25;
    if (stair === 'n') solids.push(box(x, y + h, z + d / 2 - t / 2, w, p, t, mat, { color: opts.color }));
    if (stair === 's') solids.push(box(x, y + h, z - d / 2 + t / 2, w, p, t, mat, { color: opts.color }));
    if (stair === 'e') solids.push(box(x - w / 2 + t / 2, y + h, z, t, p, d, mat, { color: opts.color }));
    if (stair === 'w') solids.push(box(x + w / 2 - t / 2, y + h, z, t, p, d, mat, { color: opts.color }));
  }
  return { solids, ramps };
}

/** A shipping container (2.6 m tall), `len` long along x or z. */
export const container = (x: number, y: number, z: number, along: 'x' | 'z', len: number, color: number): Solid =>
  along === 'x' ? box(x, y, z, len, 2.6, 2.5, 'container', { color }) : box(x, y, z, 2.5, 2.6, len, 'container', { color });

/** A pine tree: a solid trunk and a conical crown that blocks sight. */
export const pine = (x: number, z: number, s: number, y = 0, color?: number): { solid: Solid; plant: Plant } => ({
  solid: cyl(x, y - 0.3, z, Math.max(0.3, s * 0.05), s * 0.6 + 0.3, 'bark', { color: 0x5a4030 }),
  plant: { kind: 'pine', x, y, z, s, color },
});

/**
 * A distant mountain for scenery: stacked boxes, each smaller, turned and tipped a little,
 * which reads as a rough peak from afar. `cap` paints the top layers (snow).
 */
export function peak(x: number, z: number, s: number, color: number, random: () => number, cap?: { mat: Mat; color: number }): Solid[] {
  const out: Solid[] = [];
  const layers = 5;
  for (let k = 0; k < layers; k++) {
    const f = 1 - k / layers;
    const w = s * f * (0.9 + random() * 0.3), d = s * f * (0.8 + random() * 0.4);
    const top = k >= layers - 2 && cap;
    out.push(box(x + (random() - 0.5) * s * 0.1, -s * 0.15 + k * s * 0.2, z + (random() - 0.5) * s * 0.1, w, s * 0.32, d,
      top ? cap.mat : 'rock', { rot: random() * Math.PI, tilt: (random() - 0.5) * 0.25, color: top ? cap.color : color }));
  }
  return out;
}
