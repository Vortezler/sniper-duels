// Desert Town: flat-roofed adobe houses with outside stairs to the roofs, a market street
// down the middle and a pump house with a water tank in the centre. Side B is side A turned
// 180° about the centre.
import { box, boundary, cyl, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, palm, ramp, rng, room, symmetric, type Side } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid } from './types';

const W = 160, D = 120;
const H = 3.2; // storey height
const ROOF = H + 0.25; // top of a roof slab
const sandColors = [0xd9b98c, 0xcfa978, 0xe0c39a, 0xc79f70];

interface House { x: number; z: number; w: number; d: number; door: Side; stair: 'n' | 's'; color: number }

/**
 * An adobe house: a room with a door and windows, a parapet round the roof and a stair ramp
 * along one long side (rising toward +x) up to the roof.
 */
function house(h: House): { solids: Solid[]; ramps: Ramp[] } {
  const windows = (['n', 's', 'e', 'w'] as Side[]).filter(s => s !== h.door);
  const solids = room(h.x, h.z, h.w, h.d, {
    wallMat: 'adobe', roofMat: 'adobe', floorMat: 'tile', door: h.door, windows, color: h.color, roofColor: h.color,
    height: H, thick: 0.35, overhang: 0.1,
  });
  // Parapet: 0.8 m, on three sides; the stair side is open where the stair arrives.
  const p = 0.8, t = 0.25, x0 = h.x - h.w / 2, z0 = h.z - h.d / 2;
  const far = h.stair === 'n' ? h.z + h.d / 2 - t / 2 : h.z - h.d / 2 + t / 2;
  const near = h.stair === 'n' ? z0 + t / 2 : z0 + h.d - t / 2;
  solids.push(
    box(h.x, ROOF, far, h.w, p, t, 'adobe', { color: h.color }),
    box(x0 + t / 2, ROOF, h.z, t, p, h.d, 'adobe', { color: h.color }),
    box(h.x + h.w / 2 - t / 2, ROOF, h.z, t, p, h.d, 'adobe', { color: h.color }),
    // Near side: a short stub, leaving the east part open for the stair.
    box(x0 + 1.5, ROOF, near, 3, p, t, 'adobe', { color: h.color }),
  );
  const run = 6;
  const sz = h.stair === 'n' ? z0 - 0.85 : z0 + h.d + 0.85;
  const ramps = [ramp(h.x + h.w / 2 - 1.3 - run / 2, 0, sz, run, ROOF, 1.5, 'E', 'adobe', h.color)];
  // A landing joining the top of the stair to the roof.
  solids.push(box(h.x + h.w / 2 - 0.65, ROOF - 0.25, sz + (h.stair === 'n' ? 0.1 : -0.1), 1.3, 0.25, 1.75, 'adobe', { color: h.color }));
  return { solids, ramps };
}

const houses: House[] = [
  { x: -62, z: -12, w: 10, d: 7, door: 's', stair: 'n', color: 0xcfa577 }, // by spawn
  { x: -48, z: -40, w: 9, d: 7, door: 'e', stair: 's', color: 0xd6b083 },
  { x: -42, z: -16, w: 8, d: 7, door: 's', stair: 'n', color: 0xc99d6d },
  { x: -24, z: -34, w: 10, d: 6.5, door: 's', stair: 'n', color: 0xd8b48a },
  { x: -24, z: 16, w: 9, d: 7, door: 'n', stair: 's', color: 0xcda274 },
  { x: -54, z: 18, w: 10, d: 7, door: 'n', stair: 's', color: 0xd3ab7e },
  { x: -36, z: 40, w: 9, d: 6.5, door: 'n', stair: 's', color: 0xc89c6b },
];

const built = houses.map(house);

/** A market stall: four poles and a cloth roof, with a counter. */
function stall(x: number, z: number, color: number, rot = 0): Solid[] {
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (dx: number, dz: number): [number, number] => [x + dx * c + dz * s, z - dx * s + dz * c];
  return [
    ...[[-1.4, -1], [1.4, -1], [-1.4, 1], [1.4, 1]].map(([a, b]) => { const [px, pz] = at(a, b); return box(px, 0, pz, 0.12, 2.5, 0.12, 'wood', { rot }); }),
    box(x, 2.5, z, 3.2, 0.06, 2.4, 'cloth', { color, rot }),
    (() => { const [px, pz] = at(0, 0.7); return box(px, 0, pz, 2.6, 1.0, 0.6, 'wood', { rot, color: 0x8a6a46 }); })(),
  ];
}

const crate = (x: number, z: number, s = 1.1, y = 0, rot = 0) => box(x, y, z, s, s, s, 'wood', { rot, color: 0x9b7a50 });
const barrel = (x: number, z: number, y = 0) => cyl(x, y, z, 0.7, 1.05, 'metal', { color: 0x6b5a48 });
const lowWall = (x: number, z: number, w: number, d: number, h = 1.15) => box(x, 0, z, w, h, d, 'adobe', { color: 0xc9a274 });

const half: Solid[] = [
  ...built.flatMap(b => b.solids),

  // Spawn courtyard walls.
  lowWall(-70, -34, 8, 0.4, 2.2),
  lowWall(-58, -31, 0.4, 6, 2.2),
  lowWall(-66, -22, 0.4, 4),

  // Market street (along z = 0): stalls, crates and barrels.
  ...stall(-36, 4.5, 0xb3402a),
  ...stall(-28, -4.5, 0x2a6ab3),
  ...stall(-18, 4.5, 0xd3a12a),
  ...stall(-48, -4.5, 0x3a8a4a),
  crate(-31, 2.8), crate(-31, 2.8, 0.8, 1.1), crate(-32.2, 3.2),
  crate(-22, -2.6), barrel(-23.2, -3),
  crate(-11, 3), crate(-10.6, -2.4, 1.3),
  barrel(-42, 2.5), barrel(-41.2, 3.2), barrel(-52, -2.5),
  crate(-56, 3.5, 1.2), crate(-56, 3.5, 0.9, 1.2),

  // Low walls and wells scattered between the houses.
  lowWall(-34, -26, 6, 0.4),
  lowWall(-14, -18, 0.4, 7),
  lowWall(-46, 28, 7, 0.4),
  lowWall(-14, 28, 0.4, 6),
  lowWall(-60, 30, 0.4, 7),
  lowWall(-30, -48, 8, 0.4),
  cyl(-36, 0, -6, 2.2, 0.9, 'adobe', { color: 0xb8936a }), // well
  // A cart.
  box(-8, 0.5, -24, 2.4, 0.5, 1.4, 'wood', { color: 0x7a5a38, rot: 0.3 }),
  cyl(-8.3, 0, -24.9, 1.0, 0.12, 'wood', { tilt: Math.PI / 2, rot: 0.3 + Math.PI / 2, color: 0x5a4028 }),
];

// The pump house in the middle, with the water tank on stilts on its roof.
const PUMP = 4.0;
const centre: Solid[] = [
  box(0, 0, 0, 8, PUMP - 0.25, 8, 'adobe', { color: 0xc49a6c }),
  box(0, PUMP - 0.25, 0, 8.3, 0.25, 8.3, 'adobe', { color: 0xb88f62 }),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(a * 1.4, PUMP, b * 1.4, 0.25, 2.2, 0.25, 'metal', { color: 0x5a524a })),
  box(0, PUMP + 2.2, 0, 3.4, 0.2, 3.4, 'metal', { color: 0x5a524a }),
  cyl(0, PUMP + 2.4, 0, 3.2, 2.8, 'metal', { color: 0x8a7e6e }),
  // Parapet on the roof, open where the stairs arrive.
  box(0, PUMP, -4.0, 8.3, 0.8, 0.25, 'adobe', { color: 0xc49a6c }),
  box(0, PUMP, 4.0, 8.3, 0.8, 0.25, 'adobe', { color: 0xc49a6c }),
];
const centreRamps: Ramp[] = [
  // Stairs up both ends of the pump house (west rises east, east rises west).
  ramp(-7.4, 0, -2.6, 7, PUMP, 1.6, 'E', 'adobe', 0xc49a6c),
  ramp(7.4, 0, 2.6, 7, PUMP, 1.6, 'W', 'adobe', 0xc49a6c),
];

const ramps: Ramp[] = built.flatMap(b => b.ramps);

const spots: FiringSpot[] = [
  { side: 0, label: 'spawn house roof', x: -64, y: ROOF, z: -12 },
  { side: 0, label: 'north house roof', x: -48, y: ROOF, z: -41 },
  { side: 0, label: 'market roof', x: -42, y: ROOF, z: -17 },
  { side: 0, label: 'long house roof', x: -25, y: ROOF, z: -34 },
  { side: 0, label: 'south house roof', x: -25, y: ROOF, z: 17 },
  { side: 0, label: 'west house roof', x: -55, y: ROOF, z: 18 },
  { side: 0, label: 'far house roof', x: -37, y: ROOF, z: 40 },
  { side: 0, label: 'pump house roof', x: -2.8, y: PUMP, z: 2 },
  { side: 0, label: 'stall crates', x: -30, y: 0, z: 1.5 },
  { side: 0, label: 'well', x: -37.8, y: 0, z: -6 },
];

const plantsHalf: Plant[] = [];
const solidsHalf = [...half];
{
  const r = rng(5);
  for (const [x, z] of [[-58, -24], [-32, 24], [-12, -42], [-70, 8], [-44, -52], [-16, 44], [-66, 44], [-8, 12]] as const) {
    const p = palm(x, z, 7 + r() * 4);
    solidsHalf.push(p.solid);
    plantsHalf.push(p.plant);
  }
  for (let k = 0; k < 18; k++) {
    const x = -76 + r() * 66, z = -56 + r() * 112;
    if (Math.abs(z) < 7) continue;
    plantsHalf.push({ kind: r() < 0.5 ? 'cactus' : 'bush', x, y: 0, z, s: 0.9 + r() * 1.2, color: 0x8a8a4a });
  }
}

function dunes(): Solid[] {
  const r = rng(3);
  const out: Solid[] = [];
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, dist = 100 + r() * 90;
    const s = 20 + r() * 40;
    out.push(box(Math.cos(a) * dist * 1.2, -s * 0.35, Math.sin(a) * dist, s * 1.6, s * 0.5, s, 'sand', { rot: r() * Math.PI, tilt: 0.12 - r() * 0.24, color: sandColors[i % 4] }));
  }
  // Town wall stubs at the edge, render-only.
  for (const [x, z, w, d] of [[-84, -30, 3, 40], [84, 30, 3, 40], [-30, 64, 50, 3], [30, -64, 50, 3]] as const) out.push(box(x, 0, z, w, 4, d, 'adobe', { color: 0xbb9469 }));
  return out;
}

export const desert: MapDef = {
  id: 'desert',
  name: 'Desert Town',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -64, y: 0, z: -28, yaw: Math.PI / 2 }, { x: 64, y: 0, z: 28, yaw: -Math.PI / 2 }],
  solids: [
    box(0, -1, 0, W + 8, 1, D + 8, 'sand'),
    ...symmetric(solidsHalf, mirrorSolid),
    ...centre,
    ...boundary(W, D, 40),
  ],
  ramps: [...symmetric(ramps, mirrorRamp), ...centreRamps],
  plants: symmetric(plantsHalf, mirrorPlant),
  decor: [box(0, -1.2, 0, 700, 0.5, 700, 'sand', { color: 0xd2b088 }), ...dunes()],
  water: [],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'pump house roof', x: 0, y: PUMP, z: -2.8 },
    { label: 'spawn house roof', x: -62, y: ROOF, z: -12 },
  ],
  env: {
    skyTop: 0x6a9bd0, skyBottom: 0xf0dcc0, fog: 0xe6d2b4, fogNear: 90, fogFar: 350,
    sun: { x: 0.5, y: 0.9, z: 0.3 }, sunColor: 0xffe6c0, sunIntensity: 2.8,
    ambient: 0xdcd0bc, ambientGround: 0x9a7a52, ambientIntensity: 1.0,
  },
  ghillie: false,
};
