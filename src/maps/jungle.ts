// Jungle: dense trees and undergrowth split by a shallow river. Cabins, a watchtower each side
// and a rock outcrop give hard cover; foliage hides but does not stop bullets. Ghillie suits.
import { box, boundary, log, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, ramp, rng, room, symmetric, tree } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid } from './types';

const W = 160, D = 120;
const BED = -1.2;

/** A watchtower: platform at `top` on four posts, half walls, a ramp on two sides. */
function watchtower(x: number, z: number, top: number): { solids: Solid[]; ramps: Ramp[] } {
  const s = 4.4, run = 8.5;
  const solids: Solid[] = [
    box(x, top - 0.3, z, s, 0.3, s, 'plank'),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(x + (a * (s - 0.3)) / 2, 0, z + (b * (s - 0.3)) / 2, 0.3, top + 3.2, 0.3, 'bark')),
    // Half walls on the sides without ramps, a roof on top.
    box(x - s / 2 + 0.08, top, z, 0.16, 1.0, s, 'plank'),
    box(x + s / 2 - 0.08, top, z, 0.16, 1.0, s, 'plank'),
    box(x, top + 3.2, z, s + 0.8, 0.2, s + 0.8, 'wood', { color: 0x6e5a3c }),
  ];
  const ramps: Ramp[] = [
    ramp(x, 0, z + s / 2 + run / 2, 1.6, top, run, 'N', 'plank'),
    ramp(x, 0, z - s / 2 - run / 2, 1.6, top, run, 'S', 'plank'),
  ];
  return { solids, ramps };
}

const towerA = watchtower(-40, 22, 5);

const half: Solid[] = [
  // Ground west of the river.
  box(-44, -1, 0, 76, 1, D + 4, 'grass'),
  ...towerA.solids,

  // Spawn cabin and a second cabin near the middle.
  ...room(-66, -22, 7, 5.5, { wallMat: 'wood', roofMat: 'wood', floorMat: 'plank', door: 'e', windows: ['n', 's'], color: 0x7a5c3a, roofColor: 0x4d3d2a }),
  ...room(-34, -40, 8, 5, { wallMat: 'wood', roofMat: 'wood', floorMat: 'plank', door: 's', windows: ['e', 'w', 'n'], color: 0x6f5535, roofColor: 0x4d3d2a }),
  ...room(-54, 40, 6, 5, { wallMat: 'wood', roofMat: 'wood', floorMat: 'plank', door: 'e', windows: ['s'], color: 0x7a5c3a, roofColor: 0x4d3d2a }),

  // Rock outcrop on the line between the spawns, climbable from two sides.
  box(-20, 0, -10, 10, 2.6, 8, 'rock', { rot: 0.15 }),
  box(-18.5, 2.6, -12, 3.2, 1.5, 2.6, 'rock', { rot: 0.4 }),
  box(-23.5, 0, -6, 3, 3.8, 3, 'rock', { rot: 0.7 }),
  box(-14, 0, -15, 4, 1.8, 3, 'rock', { rot: -0.3 }),

  // Scattered boulders.
  box(-48, 0, -14, 2.6, 1.4, 2.2, 'rock', { rot: 0.5 }),
  box(-30, 0, 6, 2.2, 1.2, 3, 'rock', { rot: -0.4 }),
  box(-58, 0, -40, 3, 1.6, 2.4, 'rock', { rot: 0.2 }),
  box(-12, 0, 28, 2.4, 1.3, 2.4, 'rock', { rot: 0.9 }),
  box(-62, 0, 24, 2.8, 1.5, 2, 'rock', { rot: -0.2 }),

  // Fallen logs as low cover.
  log(-44, 0, -24, 6, 0.9, 0.3),
  log(-26, 0, 24, 7, 1.0, -0.5),
  log(-56, 0, 4, 5, 0.8, 1.2),
  log(-16, 0, -34, 6, 0.9, 1.4),

  // A log across the river (and its twin across the other way).
  log(0, BED, -30, 13, 1.1, Math.PI / 2 + 0.1),
];

const ramps: Ramp[] = [
  // River banks.
  ramp(-4.5, BED, 0, 3, -BED, D + 4, 'W', 'mud'),
  ...towerA.ramps,
  // Rock outcrop: a slab up from the west and a scramble from the north.
  ramp(-27.4, 0, -10.8, 4.6, 2.6, 4, 'E', 'rock'),
  ramp(-19, 0, -16.6, 4, 2.6, 4.6, 'S', 'rock'),
];

// Footbridge across the middle of the river.
const centre: Solid[] = [
  box(0, -0.3, 0, 14, 0.3, 2.6, 'plank'),
  box(0, BED, -1.1, 0.4, -BED - 0.3, 0.4, 'bark'),
  box(0, BED, 1.1, 0.4, -BED - 0.3, 0.4, 'bark'),
  box(0, 0, -1.25, 14, 0.9, 0.1, 'wood', { color: 0x5f4a30 }),
  box(0, 0, 1.25, 14, 0.9, 0.1, 'wood', { color: 0x5f4a30 }),
  box(0, BED - 0.3, 0, 13, 0.3, D + 4, 'mud'), // river bed
];

// Places kept free of trees: structures, firing spots, lanes and the river.
type Zone = [number, number, number, number]; // x0, z0, x1, z1
const structures: Zone[] = [
  [-71, -26, -61, -18], [-39, -44, -29, -36], [-58, 36, -50, 44], // cabins
  [-44, 12, -36, 32], // watchtower and ramps
  [-30, -18, -10, -2], // rock outcrop
  [-9, -60, 0, 60], // river edge
  [-70, -34, -58, -24], // spawn
];
const lanes: Zone[] = [
  // Long sightlines across the map.
  [-80, -52, -20, -46], [-60, 8, -20, 12], [-36, -28, -6, -24], [-24, 36, -4, 40],
];
const inZone = (zones: Zone[], x: number, z: number, pad: number) => zones.some(([a, b, c, d]) => x > a - pad && x < c + pad && z > b - pad && z < d + pad);
const inKeep = (x: number, z: number, pad: number) => inZone(structures, x, z, pad) || inZone(lanes, x, z, pad);

const spots: FiringSpot[] = [
  { side: 0, label: 'watchtower', x: -40, y: 5, z: 22 },
  { side: 0, label: 'rock outcrop', x: -21, y: 2.6, z: -9 },
  { side: 0, label: 'middle cabin window', x: -34, y: 0.12, z: -41 },
  { side: 0, label: 'spawn cabin', x: -64, y: 0.12, z: -22 },
  { side: 0, label: 'river log', x: -7.5, y: 0, z: -29 },
  { side: 0, label: 'north boulder', x: -59, y: 0, z: -38 },
  { side: 0, label: 'fallen log', x: -27, y: 0, z: 22.5 },
  { side: 0, label: 'bridge foot', x: -8, y: 0, z: 3 },
  { side: 0, label: 'south cabin', x: -52, y: 0.12, z: 40 },
  { side: 0, label: 'lane edge', x: -46, y: 0, z: -49 },
];

const solidsHalf = [...half];
const plantsHalf: Plant[] = [];
{
  const r = rng(42);
  const blocked = (x: number, z: number, pad: number) =>
    inKeep(x, z, pad) || spots.some(s => Math.hypot(s.x - x, s.z - z) < 2.5 + pad)
    || plantsHalf.some(p => (p.kind === 'tree') && Math.hypot(p.x - x, p.z - z) < 3.2);
  let trees = 0;
  for (let n = 0; n < 4000 && trees < 125; n++) {
    const x = -78 + r() * 69, z = -58 + r() * 116;
    if (blocked(x, z, 1.2)) continue;
    const s = 9 + r() * 9;
    const t = tree(x, z, s, 0, [0x2f5a24, 0x3b6a2a, 0x2a4e22, 0x46743a][Math.floor(r() * 4)]);
    solidsHalf.push(t.solid);
    plantsHalf.push(t.plant);
    trees++;
  }
  for (let n = 0, k = 0; n < 3000 && k < 70; n++) {
    const x = -78 + r() * 70, z = -58 + r() * 116;
    if (blocked(x, z, 0.5)) continue;
    plantsHalf.push({ kind: 'bush', x, y: 0, z, s: 1.4 + r() * 1.6 });
    k++;
  }
  for (let n = 0, k = 0; n < 3000 && k < 110; n++) {
    const x = -78 + r() * 70, z = -58 + r() * 116;
    if (inZone(structures, x, z, 0.5) || (inZone(lanes, x, z, 0) && r() < 0.8)) continue;
    plantsHalf.push({ kind: 'fern', x, y: 0, z, s: 0.8 + r() * 0.8 });
    k++;
  }
  for (let k = 0; k < 26; k++) {
    const z = -58 + r() * 116;
    if (Math.abs(z) < 3) continue;
    plantsHalf.push({ kind: 'reeds', x: -6.5 - r() * 2, y: 0, z, s: 1.1 + r() * 0.6 });
  }
}

/** Forest beyond the edge of the play space: plants only, nothing to collide with. */
function backdrop(): Plant[] {
  const r = rng(11);
  const out: Plant[] = [];
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2, dist = 1 + r() * 0.9;
    const x = Math.cos(a) * (W / 2 + 4) * (1 + r() * 0.8), z = Math.sin(a) * (D / 2 + 4) * dist;
    if (Math.abs(x) < W / 2 + 3 && Math.abs(z) < D / 2 + 3) continue;
    out.push({ kind: 'tree', x, y: 0, z, s: 12 + r() * 10, color: [0x2f5a24, 0x3b6a2a, 0x2a4e22][i % 3] });
  }
  return out;
}

export const jungle: MapDef = {
  id: 'jungle',
  name: 'Jungle',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -64, y: 0, z: -30, yaw: Math.PI / 2 }, { x: 64, y: 0, z: 30, yaw: -Math.PI / 2 }],
  solids: [...symmetric(solidsHalf, mirrorSolid), ...centre, ...boundary(W, D, 40)],
  ramps: symmetric(ramps, mirrorRamp),
  plants: [...symmetric(plantsHalf, mirrorPlant), ...backdrop()],
  decor: [box(0, -1.05, 0, 600, 0.5, 600, 'grass', { color: 0x5a7a48 })],
  water: [{ x: 0, z: 0, w: 12, d: D + 4, y: -0.45, color: 0x3d5a4a }],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'watchtower', x: -40, y: 5, z: 22 },
    { label: 'rock outcrop', x: -20, y: 2.6, z: -10 },
  ],
  env: {
    skyTop: 0x7da0b0, skyBottom: 0xc6d4c4, fog: 0x9fb39a, fogNear: 30, fogFar: 180,
    sun: { x: 0.3, y: 1, z: -0.4 }, sunColor: 0xfff0c8, sunIntensity: 1.7,
    ambient: 0xb8d4b0, ambientGround: 0x3a4a2a, ambientIntensity: 1.2,
  },
  ghillie: true,
  ghillieColors: [0x3f5f2a, 0x55703a, 0x2f4421, 0x6b6a3a],
};
