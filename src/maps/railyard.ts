// Rail Yard at dusk: five tracks run east–west through the middle, crowded with boxcars,
// flatcars, tankers and gondolas (you can shoot under a boxcar but not crawl under it). A
// footbridge crosses every track in the middle at 6 m. Each side has a station with roof
// stairs, a passenger platform, a signal box, a coal hopper and a water tower. Side B is
// side A turned 180° about the centre.
import { box, boundary, cyl, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, ramp, rng, stairBlock, symmetric, tree } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid } from './types';

const W = 160, D = 120;
const TRACKS = [-24, -12, 0, 12, 24];
const BRIDGE = 6;
const FLAT = 1.1; // flatcar deck

const boxcar = (x: number, z: number, color: number): Solid[] => [
  box(x, 0.9, z, 12, 3.2, 3, 'wood', { color }),
  box(x, 4.1, z, 12.2, 0.15, 3.2, 'metal', { color: 0x4a4440 }),
  box(x - 4.2, 0.15, z, 2.2, 0.75, 2.4, 'metal', { color: 0x2c2a28 }),
  box(x + 4.2, 0.15, z, 2.2, 0.75, 2.4, 'metal', { color: 0x2c2a28 }),
];
const flatcar = (x: number, z: number, crates: [number, number][]): Solid[] => [
  box(x, 0.15, z, 12, FLAT - 0.15, 2.8, 'metal', { color: 0x4f4a44 }),
  ...crates.map(([dx, s]) => box(x + dx, FLAT, z, s, s, s, 'wood', { color: 0x8f7048, rot: dx * 0.1 })),
];
const tanker = (x: number, z: number, color: number): Solid[] => [
  { kind: 'cyl', x, y: 1.0 + 1.3 - 5.5, z, w: 2.6, h: 11, d: 2.6, rot: Math.PI / 2, tilt: Math.PI / 2, mat: 'metal', color },
  box(x, 0.15, z, 11, 0.85, 2.2, 'metal', { color: 0x2c2a28 }),
];
const gondola = (x: number, z: number): Solid[] => [
  box(x, 0.9, z, 10, 1.7, 2.8, 'rust'),
  box(x, 2.6, z, 9.4, 0.4, 2.2, 'gravel', { color: 0x2a2826 }),
  box(x, 0.15, z, 9, 0.75, 2.2, 'metal', { color: 0x2c2a28 }),
];

const station = stairBlock(-56, -44, 16, 10, 5.5, 'brick', 'n', { roof: 'roof', parapet: 1.0, stairMat: 'concrete' });
const signalBox = stairBlock(-46, 40, 6, 10, 4.5, 'brick', 'e', { color: 0x9a5a3e, roof: 'roof', parapet: 1.0, stairMat: 'wood', stairColor: 0x6b5238 });

const half: Solid[] = [
  // Ground: track ballast in the middle, packed dirt round it.
  box(-42, -1, 0, 84, 1, 62, 'gravel'),
  box(-42, -1, -47, 84, 1, 34, 'dirt', { color: 0x7a6650 }),
  box(-42, -1, 47, 84, 1, 34, 'dirt', { color: 0x7a6650 }),
  // Rails.
  ...TRACKS.flatMap(z => [-0.72, 0.72].map(o => box(-41, 0, z + o, 82, 0.14, 0.12, 'metal', { color: 0x6a625a }))),

  // Rolling stock.
  ...boxcar(-40, -24, 0x7a3326),
  ...flatcar(-20, -24, [[-3, 1.2], [3.5, 1.1]]),
  ...tanker(-52, -12, 0x2c2c2e),
  ...boxcar(-26, -12, 0x35506a),
  ...flatcar(-30, 0, [[-2.5, 1.2], [2.5, 1.2]]),
  ...boxcar(-60, 12, 0x6a5a2a),
  ...gondola(-38, 12),
  ...flatcar(-50, 24, [[0, 1.2]]),
  ...boxcar(-16, 24, 0x4a2f4f),

  // Station with roof stairs, and the passenger platform with its canopy.
  ...station.solids,
  box(-45, 0, -18, 30, 1.0, 3, 'concrete', { color: 0xa09a90 }),
  ...[-58, -48, -38].map(x => box(x, 1.0, -18, 0.25, 3.2, 0.25, 'metal', { color: 0x3a3a3a })),
  box(-48, 4.2, -18, 24, 0.2, 3.4, 'metal', { color: 0x5a3a2a }),
  box(-52, 1.0, -18.6, 2.4, 0.5, 0.6, 'wood', { color: 0x6b5238 }),
  box(-42, 1.0, -17.4, 1.1, 1.1, 1.1, 'wood', { color: 0x8f7048 }),

  // Signal box, coal hopper, water tower and a buffer stop.
  ...signalBox.solids,
  box(-30, 0, 40, 8, 7, 6, 'rust'),
  box(-30, 7, 40, 8.4, 0.6, 6.4, 'metal', { color: 0x3a3634 }),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(-66 + a * 1.6, 0, 44 + b * 1.6, 0.3, 6, 0.3, 'metal', { color: 0x3a3634 })),
  cyl(-66, 6, 44, 4.2, 3.6, 'wood', { color: 0x7a5a3a }),
  box(-78, 0, 0, 1.2, 1.4, 3, 'metal', { color: 0xb0302a }),
  // Stacked sleepers and a lamp post (lit).
  box(-62, 0, -32, 4, 0.9, 2.2, 'wood', { color: 0x4a3626 }),
  box(-20, 0, -34, 2.2, 0.9, 4, 'wood', { color: 0x4a3626 }),
  box(-36, 0, 32, 0.25, 5, 0.25, 'metal', { color: 0x2a2a2a }),
  box(-36, 5, 32, 0.6, 0.4, 0.6, 'glow'),
  box(-62, 0, -6, 0.25, 5, 0.25, 'metal', { color: 0x2a2a2a }),
  box(-62, 5, -6, 0.6, 0.4, 0.6, 'glow'),

  // Footbridge: north stairs (the south ones are the turned copy).
  box(1.15, BRIDGE, -20, 0.2, 1.1, 40, 'metal', { color: 0x2f4a5a }),
  box(-1.15, BRIDGE, -20, 0.2, 1.1, 40, 'metal', { color: 0x2f4a5a }),
  ...[-6, -18, -30, -36].map(z => box(0, 0, z, 0.9, BRIDGE - 0.3, 0.9, 'concrete', { color: 0x8a8a86 })),
];

const halfRamps: Ramp[] = [
  ...station.ramps,
  ...signalBox.ramps,
  ramp(0, 0, -40 - 5.4, 2.4, BRIDGE, 10.8, 'S', 'metal', 0x2f4a5a),
];

// The middle: the footbridge deck and a boxcar under it on the middle track.
const centre: Solid[] = [
  box(0, BRIDGE - 0.3, 0, 2.6, 0.3, 80, 'metal', { color: 0x2f4a5a }),
  ...boxcar(0, 0, 0x5e2a22),
];

const spots: FiringSpot[] = [
  { side: 0, label: 'footbridge', x: 0, y: BRIDGE, z: -20 },
  { side: 0, label: 'footbridge stairs', x: 0, y: BRIDGE, z: -38 },
  { side: 0, label: 'station roof', x: -56, y: 5.5, z: -43 },
  { side: 0, label: 'signal box roof', x: -47, y: 4.5, z: 40 },
  { side: 0, label: 'passenger platform', x: -45, y: 1.0, z: -18 },
  { side: 0, label: 'flatcar crates', x: -30, y: FLAT, z: 0 },
  { side: 0, label: 'coal hopper', x: -36, y: 0, z: 40 },
  { side: 0, label: 'water tower', x: -69, y: 0, z: 44 },
  { side: 0, label: 'boxcar', x: -40, y: 0, z: -28.5 },
  { side: 0, label: 'tanker', x: -52, y: 0, z: -8 },
];

const plantsHalf: Plant[] = [];
const solidsHalf = [...half];
{
  const r = rng(41);
  for (const [x, z] of [[-76, 54], [-60, 56], [-76, -54], [-24, -54], [-12, 52]] as const) {
    const t = tree(x, z, 8 + r() * 4, 0, 0x4a5a30);
    solidsHalf.push(t.solid);
    plantsHalf.push(t.plant);
  }
  for (let k = 0; k < 16; k++) {
    const z = (r() < 0.5 ? -1 : 1) * (34 + r() * 24);
    plantsHalf.push({ kind: r() < 0.5 ? 'bush' : 'reeds', x: -80 + r() * 74, y: 0, z, s: 0.7 + r() * 0.9, color: 0x6a7040 });
  }
}

function scenery(): Solid[] {
  const r = rng(12);
  const out: Solid[] = [box(0, -1.4, 0, 700, 0.5, 700, 'dirt', { color: 0x5a4a3a })];
  // The tracks run on out of the yard, with factories, chimneys and hills beyond.
  for (const z of TRACKS) out.push(box(0, -0.9, z, 600, 0.9, 3, 'gravel'));
  for (let i = 0; i < 24; i++) {
    const side = i % 2 ? 1 : -1, x = -240 + r() * 480, z = side * (80 + r() * 90);
    const w = 12 + r() * 30, h = 6 + r() * 18;
    out.push(box(x, -1, z, w, h, 10 + r() * 20, i % 3 ? 'brick' : 'metal', { color: i % 3 ? 0x7a4a3a : 0x5a5e62 }));
    if (i % 4 === 0) out.push(cyl(x + 3, -1, z, 3, h + 20, 'brick', { color: 0x6a3a2a }));
  }
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, dist = 260 + r() * 80, s = 60 + r() * 60;
    out.push(box(Math.cos(a) * dist, -10, Math.sin(a) * dist, s, s * 0.4, s, 'grass', { rot: r(), color: 0x3a3a2e }));
  }
  return out;
}

export const railyard: MapDef = {
  id: 'railyard',
  name: 'Rail Yard',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -70, y: 0, z: -20, yaw: Math.PI / 2 }, { x: 70, y: 0, z: 20, yaw: -Math.PI / 2 }],
  solids: [
    ...symmetric(solidsHalf, mirrorSolid),
    ...centre,
    ...boundary(W, D, 40),
  ],
  ramps: symmetric(halfRamps, mirrorRamp),
  plants: symmetric(plantsHalf, mirrorPlant),
  decor: scenery(),
  water: [],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'footbridge', x: 0, y: BRIDGE, z: 10 },
    { label: 'station roof', x: -58, y: 5.5, z: -45 },
  ],
  env: {
    skyTop: 0x2e3f70, skyBottom: 0xf0955a, fog: 0xc88a66, fogNear: 80, fogFar: 330,
    sun: { x: 0.85, y: 0.25, z: -0.25 }, sunColor: 0xffb070, sunIntensity: 2.5,
    ambient: 0xd8a088, ambientGround: 0x4a3a40, ambientIntensity: 1.05,
  },
  ghillie: false,
};
