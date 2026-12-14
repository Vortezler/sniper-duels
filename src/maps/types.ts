import type { MapId, Vec3 } from '../shared/types';

export type Mat =
  | 'concrete' | 'roof' | 'metal' | 'rust' | 'facade' | 'glass' | 'wood' | 'plank' | 'adobe'
  | 'plaster' | 'sand' | 'dirt' | 'grass' | 'mud' | 'bark' | 'rock' | 'tile' | 'cloth' | 'brick'
  | 'asphalt' | 'snow' | 'ice' | 'stone' | 'gravel' | 'container' | 'glow' | 'invisible';

/**
 * A solid block. `y` is the bottom of the unrotated block (its centre is y + h/2). It turns
 * about its own x axis by `tilt` (sloped beams, logs), then about the vertical by `rot`.
 */
export interface Solid {
  kind?: 'box' | 'cyl';
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rot?: number;
  tilt?: number;
  mat: Mat;
  color?: number;
}

/** A wedge rising toward `up` (N = -z, S = +z, E = +x, W = -x). `y` is the bottom. */
export interface Ramp {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  up: 'N' | 'S' | 'E' | 'W';
  mat: Mat;
  color?: number;
}

/**
 * Plants. They block sight (both players render the same ones) but not bullets or movement.
 * `s` is the overall size in metres; the sight volume is a sphere at the crown.
 */
export interface Plant {
  kind: 'bush' | 'tree' | 'palm' | 'fern' | 'reeds' | 'cactus' | 'pine';
  x: number;
  y: number;
  z: number;
  s: number;
  color?: number;
}

export interface Spawn extends Vec3 {
  yaw: number;
}

export interface FiringSpot extends Vec3 {
  side: 0 | 1;
  label: string;
}

export interface Environment {
  skyTop: number;
  skyBottom: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: Vec3;
  sunColor: number;
  sunIntensity: number;
  ambient: number;
  ambientGround: number;
  ambientIntensity: number;
}

export interface Water {
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  color: number;
}

export interface MapDef {
  id: MapId;
  name: string;
  width: number;
  depth: number;
  /** Falling below this height kills. */
  killY: number;
  /** spawns[0] is side A, spawns[1] side B. */
  spawns: [Spawn, Spawn];
  solids: Solid[];
  ramps: Ramp[];
  plants: Plant[];
  /** Render-only scenery outside the play space (no collision). */
  decor: Solid[];
  water: Water[];
  firing: FiringSpot[];
  /** High spots that must have two or more routes (checked by hand, listed for check-maps reachability). */
  high: (Vec3 & { label: string })[];
  env: Environment;
  ghillie: boolean;
  /** Colours for the ghillie suit on this map. */
  ghillieColors?: number[];
}

/** Sight volume of a plant, used by check-maps and nothing else. */
export function plantSight(p: Plant) {
  switch (p.kind) {
    case 'tree': return { c: { x: p.x, y: p.y + p.s * 0.72, z: p.z }, r: p.s * 0.32 };
    case 'palm': return { c: { x: p.x, y: p.y + p.s * 0.92, z: p.z }, r: p.s * 0.22 };
    case 'bush': return { c: { x: p.x, y: p.y + p.s * 0.45, z: p.z }, r: p.s * 0.55 };
    case 'fern': return { c: { x: p.x, y: p.y + p.s * 0.35, z: p.z }, r: p.s * 0.5 };
    case 'reeds': return { c: { x: p.x, y: p.y + p.s * 0.5, z: p.z }, r: p.s * 0.45 };
    case 'cactus': return { c: { x: p.x, y: p.y + p.s * 0.5, z: p.z }, r: p.s * 0.15 };
    case 'pine': return { c: { x: p.x, y: p.y + p.s * 0.45, z: p.z }, r: p.s * 0.22 };
  }
}
