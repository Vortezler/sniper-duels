// Red Canyon: a dry river canyon running north–south through the middle, a ledge either side
// and a high mesa behind each ledge. Trails climb the cliff faces; two rope bridges cross
// the canyon at ledge height and a stone arch runs over a rock pillar in the middle. The
// high mesas hold a mining camp with a lookout. Side B is side A turned 180° about the centre.
import { box, boundary, cyl, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, ramp, rng, span, stairBlock, symmetric, walk } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid } from './types';

const W = 160, D = 120;
const LEDGE = 3.5; // the canyon-side ledge
const MESA = 7.5; // the high mesa
const PILLAR = 6.5; // the rock pillar in the middle
const CLIFF1 = -18; // canyon floor to ledge (x on side A)
const CLIFF2 = -48; // ledge to mesa
const reds = [0xb4552f, 0xc26a3c, 0xa64a2a, 0xcf7d4c, 0x9c4426];

const rock = (x: number, y: number, z: number, w: number, h: number, d: number, i: number, rot = 0) =>
  box(x, y, z, w, h, d, 'rock', { rot, color: reds[i % reds.length] });

const pillarTop = { x: 0, z: 0, w: 7, d: 7, h: PILLAR };
const ledgeA = { x: (CLIFF1 + CLIFF2) / 2, z: 0, w: CLIFF1 - CLIFF2, d: D, h: LEDGE };

const lookout = stairBlock(-66, 34, 8, 7, 4, 'wood', 's', { y: MESA, color: 0x7a5a3a, roof: 'plank', parapet: 1.0, stairMat: 'plank' });
const shack = stairBlock(-34, -26, 7, 6, 3, 'wood', 'w', { y: LEDGE, color: 0x6e5236, roof: 'roof', parapet: 0.9, stairMat: 'plank' });

const half: Solid[] = [
  // Canyon floor (side A half), ledge and mesa, each a slab of red rock.
  box(-9, -1, 0, 18, 1, D + 8, 'sand', { color: 0xc98f62 }),
  rock(ledgeA.x, -1, 0, ledgeA.w, LEDGE + 1, D + 8, 1),
  rock((CLIFF2 - 84) / 2, -1, 0, 84 + CLIFF2, MESA + 1, D + 8, 0),
  // Broken cliff faces: rock slabs leaning on the walls (cover at their feet).
  rock(CLIFF1 + 1, 0, -44, 2.4, 2.4, 7, 2, 0.15),
  rock(CLIFF1 + 1.2, 0, 22, 2.6, 2.8, 5, 3, -0.2),
  rock(CLIFF2 + 1, LEDGE, 12, 2.2, 2.2, 6, 4, 0.1),
  rock(CLIFF2 + 1.1, LEDGE, -40, 2.4, 2.6, 5, 0, -0.15),

  // Canyon floor: boulders and a dead riverbed.
  rock(-8, 0, -20, 3.2, 1.6, 2.6, 2, 0.5),
  rock(-12, 0, 8, 2.4, 1.3, 3.4, 3, -0.4),
  rock(-5, 0, 40, 4, 2.2, 3, 1, 0.2),
  rock(-14, 0, -48, 2.6, 1.4, 2.2, 4, 0.9),
  rock(-7, 0, 30, 1.6, 1.0, 1.6, 0, 0.3),
  // A wrecked ore cart and rails on the floor.
  box(-10, 0, -34, 1.4, 1.2, 2.2, 'rust', { rot: 0.3 }),
  box(-11, 0, -30, 0.15, 0.12, 30, 'metal', { color: 0x4a4440 }),
  box(-12.4, 0, -30, 0.15, 0.12, 30, 'metal', { color: 0x4a4440 }),

  // Ledge: rocks along the rim (sniper cover), the mine shack, timber props and a mine mouth.
  ...shack.solids,
  rock(-21, LEDGE, -10, 2.6, 1.1, 3, 1, 0.2),
  rock(-22, LEDGE, 30, 3, 1.2, 2.2, 2, -0.3),
  rock(-26, LEDGE, 4, 1.8, 1.0, 1.8, 3, 0.6),
  rock(-30, LEDGE, 46, 3.4, 2.2, 3, 0, 0.4),
  box(-36, LEDGE, 10, 1.2, 1.1, 1.2, 'wood', { color: 0x8f7048 }),
  box(-37.3, LEDGE, 10.4, 1.2, 1.1, 1.2, 'wood', { color: 0x86683f, rot: 0.4 }),
  // Mine mouth in the mesa cliff: a timber frame (decoration) and a dark doorway.
  box(CLIFF2 - 0.2, LEDGE, -8, 0.5, 3.2, 0.4, 'wood', { color: 0x5a4028 }),
  box(CLIFF2 - 0.2, LEDGE, -4, 0.5, 3.2, 0.4, 'wood', { color: 0x5a4028 }),
  box(CLIFF2 - 0.2, LEDGE + 3.2, -6, 0.5, 0.4, 4.6, 'wood', { color: 0x5a4028 }),
  box(CLIFF2 + 0.05, LEDGE, -6, 0.12, 3.2, 3.6, 'mud', { color: 0x231c18 }),

  // Mesa: the mining camp with a lookout, a water tank on stilts, hoodoos and rocks.
  ...lookout.solids,
  rock(-64, MESA, -18, 6, 4.5, 6, 2, 0.3), // hoodoo between the spawn and the canyon
  rock(-64.5, MESA + 4.5, -18.2, 4, 1.6, 4, 3, 0.8),
  rock(-56, MESA, 20, 3, 2.6, 3, 4, 0.2),
  rock(-52, MESA, -30, 2.6, 1.2, 2, 1, -0.4),
  rock(-74, MESA, 6, 2.4, 1.3, 3.2, 0, 0.1),
  rock(-60, MESA, 52, 4, 3.5, 3, 3, 0.6),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(-74 + a * 1.2, MESA, 46 + b * 1.2, 0.25, 4, 0.25, 'wood', { color: 0x5a4028 })),
  cyl(-74, MESA + 4, 46, 3.2, 2.6, 'wood', { color: 0x8a6a46 }),
  box(-58, MESA, -48, 1.4, 1.2, 2.4, 'rust', { rot: 0.2 }),
  box(-70, MESA, -38, 4, 1.0, 1.4, 'wood', { color: 0x7a5c3a }),

  // Rope bridge over the canyon at ledge height, plank deck with rope rails.
  walk(CLIFF1 - 0.5, LEDGE, -38, -CLIFF1 + 0.5, LEDGE, -38, 1.8, 'plank', 0.3, 0x8a6a46),
  box(0, LEDGE + 0.9, -38.95, -2 * CLIFF1, 0.06, 0.06, 'cloth', { color: 0xc8b48a }),
  box(0, LEDGE + 0.9, -37.05, -2 * CLIFF1, 0.06, 0.06, 'cloth', { color: 0xc8b48a }),

  // Arch from the ledge to the pillar.
  span(ledgeA, CLIFF1 - 1, -1.5, pillarTop, -2, -1.5, 2.4, 'rock', 0xb4552f),
];

const halfRamps: Ramp[] = [
  ...lookout.ramps,
  ...shack.ramps,
  // Trails: floor to ledge along the cliff (two each side), ledge to mesa (two).
  ramp(CLIFF1 + 0.8, 0, -24 - 3.3, 1.6, LEDGE, 6.6, 'N', 'dirt', 0xa86a44),
  ramp(CLIFF1 + 0.8, 0, 40 + 3.3, 1.6, LEDGE, 6.6, 'N', 'dirt', 0xa86a44),
  ramp(CLIFF2 + 0.8, LEDGE, 30 - 3.6, 1.6, MESA - LEDGE, 7.2, 'S', 'dirt', 0xa86a44),
  ramp(CLIFF2 + 0.8, LEDGE, -20 + 3.6, 1.6, MESA - LEDGE, 7.2, 'N', 'dirt', 0xa86a44),
];

// The pillar in the middle of the canyon, its top reached over the two arches.
const centre: Solid[] = [
  rock(0, -1, 0, pillarTop.w, PILLAR + 1, pillarTop.d, 4),
  rock(0, PILLAR, 0, 2.2, 1.4, 2.2, 1, 0.6),
  rock(1.5, 0, 6.5, 4, 2.4, 6, 2, 0.3),
  rock(-1.5, 0, -6.5, 4, 2.4, 6, 2, 0.3),
];

const spots: FiringSpot[] = [
  { side: 0, label: 'mesa rim', x: -50, y: MESA, z: 8 },
  { side: 0, label: 'lookout', x: -66, y: MESA + 4, z: 33 },
  { side: 0, label: 'hoodoo', x: -59, y: MESA, z: -14.5 },
  { side: 0, label: 'water tank', x: -71, y: MESA, z: 44 },
  { side: 0, label: 'shack roof', x: -34, y: LEDGE + 3, z: -25 },
  { side: 0, label: 'ledge rocks', x: -23.8, y: LEDGE, z: -10 },
  { side: 0, label: 'bridge end', x: -21, y: LEDGE, z: -36 },
  { side: 0, label: 'pillar top', x: -1.5, y: PILLAR, z: 2 },
  { side: 0, label: 'canyon boulders', x: -5, y: 0, z: -23.5 },
  { side: 0, label: 'riverbed', x: -3, y: 0, z: 35 },
];

const plantsHalf: Plant[] = [];
{
  const r = rng(21);
  for (let k = 0; k < 22; k++) {
    const where = r();
    const x = where < 0.3 ? -16 + r() * 14 : where < 0.6 ? -46 + r() * 26 : -82 + r() * 32;
    const y = where < 0.3 ? 0 : where < 0.6 ? LEDGE : MESA;
    const z = -56 + r() * 112;
    plantsHalf.push({ kind: r() < 0.45 ? 'cactus' : 'bush', x, y, z, s: 0.8 + r() * 1.3, color: r() < 0.5 ? 0x7a7a3a : 0x8a7a4a });
  }
}

function scenery(): Solid[] {
  const r = rng(8);
  const out: Solid[] = [box(0, -1.6, 0, 700, 0.5, 700, 'sand', { color: 0xc98f62 })];
  // Distant buttes and mesas, and the canyon running on beyond the map's ends.
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2, dist = 130 + r() * 120, s = 20 + r() * 40;
    out.push(box(Math.cos(a) * dist * 1.2, -1, Math.sin(a) * dist, s, s * (0.4 + r() * 0.8), s * (0.7 + r() * 0.6), 'rock', { rot: r() * Math.PI, color: reds[i % reds.length] }));
  }
  for (const s of [-1, 1]) {
    out.push(box(s * -51, -1, s * 100, 66, MESA + 1, 80, 'rock', { color: reds[0] }));
    out.push(box(s * 51, -1, s * 100, 66, MESA + 2, 80, 'rock', { color: reds[2] }));
  }
  return out;
}

export const canyon: MapDef = {
  id: 'canyon',
  name: 'Red Canyon',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -70, y: MESA, z: -22, yaw: Math.PI / 2 }, { x: 70, y: MESA, z: 22, yaw: -Math.PI / 2 }],
  solids: [
    ...symmetric(half, mirrorSolid),
    ...centre,
    ...boundary(W, D, 40),
  ],
  ramps: symmetric(halfRamps, mirrorRamp),
  plants: symmetric(plantsHalf, mirrorPlant),
  decor: scenery(),
  water: [],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'pillar top', x: 1.5, y: PILLAR, z: -2 },
    { label: 'lookout', x: -66, y: MESA + 4, z: 35 },
  ],
  env: {
    skyTop: 0x4f86c6, skyBottom: 0xf2c69a, fog: 0xe6b88c, fogNear: 90, fogFar: 380,
    sun: { x: -0.45, y: 0.7, z: 0.5 }, sunColor: 0xffd6a6, sunIntensity: 2.7,
    ambient: 0xf0cba6, ambientGround: 0x8a4a2a, ambientIntensity: 1.0,
  },
  ghillie: false,
};
