// Skyscrapers: duel across rooftops joined by planks, beams and a crane jib. The street is
// far below: falling off a roof is a death that scores for the opponent. Side B is side A
// turned 180° about the centre.
import { acUnit, box, boundary, hut, mirrorSolid, mirrorSpot, rng, span, symmetric, tower, waterTank, type Rect } from './kit';
import type { FiringSpot, MapDef, Solid } from './types';

const colors = [0x8a9098, 0x9c8f80, 0x6f7c88, 0xa49a8c, 0x7d8790, 0x8f8478];

// Buildings on side A (x < 0): centre x, z, width, depth, roof height.
const blocks: [number, number, number, number, number][] = [
  [-64, -28, 20, 24, 30], // B1 spawn
  [-42, -44, 14, 14, 38], // B2 perch
  [-44, -6, 16, 14, 27], // B3
  [-22, -30, 14, 16, 33], // B4
  [-22, 2, 12, 12, 23], // B5
  [-62, 10, 16, 16, 27], // B6
  [-40, 30, 18, 16, 30], // B7
  [0, -36, 12, 12, 28], // D (its twin sits at 0, 36)
];

// Roof tops (the roof slab is 0.2 m wider than the building).
const top = (i: number): Rect => { const [x, z, w, d, h] = blocks[i]; return { x, z, w: w + 0.2, d: d + 0.2, h }; };
const [B1, B2, B3, B4, B5, B6, B7, D] = blocks.map((_, i) => top(i));
const C: Rect = { x: 0, z: 0, w: 14.2, d: 14.2, h: 40 };
const turned = (r: Rect): Rect => ({ ...r, x: -r.x, z: -r.z });

const half: Solid[] = [
  ...blocks.flatMap(([x, z, w, d, h], i) => tower(x, z, w, d, h, colors[i % colors.length])),

  // Planks and beams between roofs.
  span(B1, -56, -17, B3, -50, -12, 1.8, 'plank'),
  span(B1, -62, -39, B2, -47, -48),
  span(B2, -36, -40, B4, -28, -36),
  span(B3, -37, -1, B5, -27, 2, 1.8, 'plank'),
  span(B4, -16, -23, C, -6, -6),
  span(B1, -64, -17, B6, -62, 3, 2.0, 'plank'),
  span(B6, -55, 17, B7, -48, 23),
  span(B7, -32, 23, B5, -24, 7, 1.8, 'plank'),
  span(B4, -16, -34, D, -5, -36),
  span(B3, -51, 0, B6, -55, 3, 1.8, 'plank'),
  // Crane jib from D across to the far side's B7.
  span(D, 5, -34, turned(B7), 32, -32, 1.4, 'rust'),
  box(0, 28, -34, 2.4, 1.2, 2.4, 'rust'), // jib counterweight

  // B1 (spawn roof): stair hut, AC units, low wall.
  ...hut(-61, 30, -27, 3, 6, 3),
  ...acUnit(-70, 30, -36),
  ...acUnit(-56.5, 30, -32, Math.PI / 2),
  box(-58, 30, -21, 5, 1.1, 0.3, 'concrete'),
  ...waterTank(-70, 30, -19),

  // B2 perch: parapet on two sides, a box to hide behind.
  box(-42, 38, -50.8, 13.5, 1.1, 0.3, 'concrete'),
  box(-48.8, 38, -46, 0.3, 1.1, 9, 'concrete'),
  box(-38, 38, -45, 2, 1.3, 1.5, 'metal', { color: 0x9aa2a8 }),

  // B3: AC rows and a vent block.
  ...acUnit(-47, 27, -9),
  ...acUnit(-41, 27, -9),
  box(-45, 27, -1.5, 4, 1.6, 2, 'concrete'),
  box(-38.5, 27, -11, 0.3, 1.1, 3.5, 'concrete'),

  // B4: water tank, hut, edge wall facing the middle.
  ...waterTank(-26, 33, -26),
  ...hut(-20, 33, -33, 4, 3, 2.6),
  box(-15.6, 33, -28, 0.3, 1.1, 6, 'concrete'),

  // B5: a billboard frame and a crate.
  box(-17, 23, 6, 0.4, 3.2, 4, 'metal', { color: 0x4a5056 }),
  box(-25, 23, -1, 1.4, 1.2, 1.4, 'wood'),

  // B6: low walls and AC.
  ...acUnit(-66, 27, 14),
  box(-58, 27, 8, 4, 1.1, 0.3, 'concrete'),
  box(-55, 27, 12, 0.3, 1.1, 4, 'concrete'),

  // B7: hut, tank, parapet facing the middle.
  ...hut(-43, 30, 34, 4, 3, 2.6),
  ...waterTank(-35, 30, 34),
  box(-31.6, 30, 28, 0.3, 1.1, 6, 'concrete'),
  box(-40, 30, 22.4, 6, 1.1, 0.3, 'concrete'),

  // D: a machine room.
  box(2.5, 28, -39, 3, 2.4, 3, 'metal', { color: 0xc9c2b4 }),
];

// The centre tower: the tallest roof, reached from B4 on either side.
const centre: Solid[] = [
  ...tower(0, 0, 14, 14, 40, 0x7f8890),
  box(0, 40, 0, 3, 2.6, 3, 'concrete', { color: 0xbfb8ac }), // lift housing
  box(-4, 40, 4, 0.3, 1.1, 4, 'concrete'),
  box(4, 40, -4, 0.3, 1.1, 4, 'concrete'),
  box(0, 42.6, 0, 0.12, 6, 0.12, 'metal', { color: 0x40454a }), // antenna
];

const spots: FiringSpot[] = [
  { side: 0, label: 'B1 low wall', x: -58, y: 30, z: -22 },
  { side: 0, label: 'B2 perch', x: -42, y: 38, z: -45 },
  { side: 0, label: 'B3 vent', x: -45, y: 27, z: -4 },
  { side: 0, label: 'B4 edge wall', x: -17, y: 33, z: -28 },
  { side: 0, label: 'B5 billboard', x: -18.5, y: 23, z: 4 },
  { side: 0, label: 'B6 corner', x: -57, y: 27, z: 10 },
  { side: 0, label: 'B7 parapet', x: -33, y: 30, z: 28 },
  { side: 0, label: 'D machine room', x: 0, y: 28, z: -38 },
  { side: 0, label: 'B4 tank', x: -26, y: 33, z: -32 },
];

// Distant skyline and the street, render-only except the street (it catches stray bullets).
function skyline(): Solid[] {
  const r = rng(7);
  const out: Solid[] = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + r() * 0.08;
    const dist = 150 + r() * 120;
    const w = 14 + r() * 22, h = 25 + r() * 70;
    out.push(box(Math.cos(a) * dist * 1.25, 0, Math.sin(a) * dist, w, h, w * (0.7 + r() * 0.6), 'facade', { color: colors[i % colors.length], rot: r() * 0.3 }));
  }
  // Street-level blocks just outside the play space.
  for (const [x, z, w, d, h] of [[-92, -40, 14, 30, 34], [-92, 20, 14, 30, 27], [92, 40, 14, 30, 34], [92, -20, 14, 30, 27], [-40, -72, 40, 14, 31], [40, 72, 40, 14, 31], [30, -72, 30, 14, 24], [-30, 72, 30, 14, 24]] as const) {
    out.push(...tower(x, z, w, d, h, 0x847d74));
  }
  return out;
}

export const skyscrapers: MapDef = {
  id: 'skyscrapers',
  name: 'Skyscrapers',
  width: 160,
  depth: 120,
  killY: 15,
  spawns: [{ x: -66, y: 30, z: -26, yaw: 1.95 }, { x: 66, y: 30, z: 26, yaw: 1.95 - Math.PI }],
  solids: [
    box(0, -1, 0, 400, 1, 400, 'asphalt'),
    ...symmetric(half, mirrorSolid),
    ...centre,
    ...boundary(160, 120, 70, 10),
  ],
  ramps: [],
  plants: [],
  decor: skyline(),
  water: [],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'centre tower', x: 0, y: 40, z: -4 },
    { label: 'B2 perch', x: -42, y: 38, z: -42 },
    { label: "B2' perch", x: 42, y: 38, z: 42 },
  ],
  env: {
    skyTop: 0x4f86cf, skyBottom: 0xd7e6f2, fog: 0xc9d8e6, fogNear: 200, fogFar: 600,
    sun: { x: -0.45, y: 0.85, z: 0.35 }, sunColor: 0xfff0d8, sunIntensity: 2.4,
    ambient: 0xbcd4f0, ambientGround: 0x5d5a55, ambientIntensity: 1.05,
  },
  ghillie: false,
};
