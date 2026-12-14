// Moonlit Temple: ruins at night. A stepped pyramid in the middle with a shrine on top and
// stairs up its east and west faces; colonnades, a reflecting pool, a gate tower and a side
// temple each side, and a walled courtyard round each spawn. Braziers light the stairs.
// Side B is side A turned 180° about the centre.
import { box, boundary, cyl, log, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, peak, ramp, rng, stairBlock, symmetric, tree, wall } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid, Water } from './types';

const W = 160, D = 120;
const TIER = 2.2; // height of each pyramid step
const STONE = 0x8c877c, DARK = 0x6f6a60, MOSS = 0x7a8068;

const column = (x: number, z: number, h = 5, color = STONE): Solid[] => [
  box(x, 0, z, 1.5, 0.4, 1.5, 'stone', { color: DARK }),
  cyl(x, 0.4, z, 1.1, h - 0.4, 'stone', { color }),
  ...(h >= 5 ? [box(x, h, z, 1.5, 0.35, 1.5, 'stone', { color: DARK })] : []),
];
const fallen = (x: number, z: number, len: number, rot: number): Solid => ({ ...log(x, 0, z, len, 1.1, rot), mat: 'stone', color: MOSS });
const brazier = (x: number, z: number, y = 0): Solid[] => [
  cyl(x, y, z, 0.9, 1.0, 'stone', { color: DARK }),
  cyl(x, y + 1.0, z, 0.7, 0.25, 'glow'),
];

const gate = stairBlock(-44, -30, 6, 10, 5.5, 'stone', 'e', { color: STONE, parapet: 1.0, stairColor: DARK });
const sideTemple = stairBlock(-52, 24, 10, 12, 4.5, 'stone', 'e', { color: 0x948e82, roof: 'stone', roofColor: DARK, parapet: 1.0, stairColor: DARK });

const half: Solid[] = [
  box(-41, -1, 0, 86, 1, D + 8, 'grass', { color: 0x58665c }),

  // Spawn courtyard: broken walls with a doorway and windows.
  ...wall(-78, 0, -40, 'x', 22, 0.8, 3.5, 'stone', [{ at: 9, width: 2.2, bottom: 0, top: 2.6 }], STONE),
  ...wall(-56, 0, -40, 'z', 28, 0.8, 3.5, 'stone', [{ at: 8, width: 2.4, bottom: 0, top: 2.6 }, { at: 19, width: 1.6, bottom: 1.2, top: 2.2 }], STONE),
  ...wall(-78, 0, -12, 'x', 12, 0.8, 2.4, 'stone', [], MOSS),
  box(-70, 0, -12, 1.2, 1.2, 1.2, 'stone', { color: DARK, rot: 0.4 }),

  // Gate tower and side temple, both with roof stairs.
  ...gate.solids,
  ...sideTemple.solids,

  // Colonnade: two rows of columns, some broken.
  ...[-44, -36, -28, -20, -12, 12, 20, 28, 36, 44].flatMap((z, i) => [
    ...column(-31, z, i % 3 === 1 ? 2.4 : 5),
    ...column(-37, z + 4, i % 4 === 2 ? 1.6 : 5, i % 2 ? STONE : MOSS),
  ]),
  fallen(-34, -4, 5, 1.2),
  fallen(-40, 6, 4.5, 0.2),
  fallen(-25, -30, 4, 2.4),

  // Reflecting pool: a low stone rim round shallow water.
  box(-24, 0, 12, 9, 0.45, 0.5, 'stone', { color: DARK }),
  box(-24, 0, 32, 9, 0.45, 0.5, 'stone', { color: DARK }),
  box(-28.25, 0, 22, 0.5, 0.45, 19.5, 'stone', { color: DARK }),
  box(-19.75, 0, 22, 0.5, 0.45, 19.5, 'stone', { color: DARK }),

  // Obelisks, statues and a ruined arch.
  box(-20, 0, -44, 1.4, 8, 1.4, 'stone', { color: DARK }),
  box(-20, 8, -44, 0.9, 1, 0.9, 'stone', { color: DARK, rot: Math.PI / 4 }),
  box(-44, 0, 46, 1.4, 7, 1.4, 'stone', { color: DARK }),
  box(-62, 0, 6, 1.2, 4.2, 1.2, 'stone', { color: STONE }),
  box(-62, 0, 14, 1.2, 4.2, 1.2, 'stone', { color: STONE }),
  box(-62, 4.2, 10, 1.4, 0.8, 9.2, 'stone', { color: DARK }),
  box(-66, 0, 32, 2, 1.3, 2, 'stone', { color: MOSS, rot: 0.3 }),
  box(-72, 0, 44, 3, 1.1, 1.6, 'stone', { color: MOSS, rot: -0.2 }),
  box(-48, 0, -4, 2.4, 1.0, 1.4, 'stone', { color: DARK, rot: 0.7 }),

  // Braziers at the foot of the stairs and by the gates.
  ...brazier(-20.5, -3.5), ...brazier(-20.5, 3.5),
  ...brazier(-58, -20), ...brazier(-46, 18),
  ...brazier(-8, -19.5),
];

const halfRamps: Ramp[] = [
  ...gate.ramps,
  ...sideTemple.ramps,
  // Main stairs up the west face, one flight per step of the pyramid.
  ramp(-17, 0, 0, 4, TIER, 3, 'E', 'stone', DARK),
  ramp(-13, TIER, 0, 4, TIER, 3, 'E', 'stone', DARK),
  ramp(-9, 2 * TIER, 0, 4, TIER, 3, 'E', 'stone', DARK),
  // A side flight up the north face to the first terrace.
  ramp(-6, 0, -17, 3, TIER, 4, 'S', 'stone', DARK),
];

const water: Water[] = [{ x: -24, z: 22, w: 8, d: 19.5, y: 0.3, color: 0x1e3550 }];

// The pyramid and its shrine.
const centre: Solid[] = [
  box(0, 0, 0, 30, TIER, 30, 'stone', { color: STONE }),
  box(0, TIER, 0, 22, TIER, 22, 'stone', { color: 0x858074 }),
  box(0, 2 * TIER, 0, 14, TIER, 14, 'stone', { color: 0x7e796e }),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => cyl(a * 2.5, 3 * TIER, b * 2.5, 0.9, 3, 'stone', { color: STONE })),
  box(0, 3 * TIER + 3, 0, 6.8, 0.5, 6.8, 'stone', { color: DARK }),
  box(0, 3 * TIER, 0, 1.4, 0.9, 1.4, 'stone', { color: DARK }),
  cyl(0, 3 * TIER + 0.9, 0, 0.9, 0.25, 'glow'),
];

const spots: FiringSpot[] = [
  { side: 0, label: 'temple summit', x: -4.8, y: 3 * TIER, z: -4.8 },
  { side: 0, label: 'upper terrace', x: -9, y: 2 * TIER, z: 8 },
  { side: 0, label: 'lower terrace', x: -13, y: TIER, z: -10 },
  { side: 0, label: 'side temple roof', x: -53, y: 4.5, z: 24 },
  { side: 0, label: 'gate tower', x: -45, y: 5.5, z: -30 },
  { side: 0, label: 'colonnade', x: -34, y: 0, z: -18 },
  { side: 0, label: 'pool', x: -17.5, y: 0, z: 22 },
  { side: 0, label: 'courtyard', x: -60, y: 0, z: -26 },
  { side: 0, label: 'fallen column', x: -41, y: 0, z: 8.5 },
  { side: 0, label: 'arch', x: -64, y: 0, z: 10 },
];

const plantsHalf: Plant[] = [];
const solidsHalf = [...half];
{
  const r = rng(31);
  for (const [x, z] of [[-76, -50], [-50, -52], [-78, 20], [-70, 54], [-56, 50], [-26, 52], [-40, -54], [-14, 54], [-78, -4]] as const) {
    const t = tree(x, z, 9 + r() * 6, 0, 0x2a3f2e);
    solidsHalf.push(t.solid);
    plantsHalf.push(t.plant);
  }
  for (let k = 0; k < 26; k++) {
    const x = -80 + r() * 62, z = -56 + r() * 112;
    plantsHalf.push({ kind: r() < 0.6 ? 'fern' : 'bush', x, y: 0, z, s: 0.8 + r() * 1.0, color: 0x3a5a3a });
  }
}

function scenery(): Solid[] {
  const r = rng(6);
  const out: Solid[] = [box(0, -1.4, 0, 700, 0.5, 700, 'grass', { color: 0x2e3a34 })];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + r() * 0.2, dist = 170 + r() * 90, s = 40 + r() * 50;
    out.push(...peak(Math.cos(a) * dist * 1.2, Math.sin(a) * dist, s, 0x343a48, r));
  }
  // Distant ruined towers.
  for (const [x, z, h] of [[-110, 60, 18], [120, -40, 22], [40, 110, 14], [-60, -120, 16]] as const) out.push(box(x, -1, z, 6, h, 6, 'stone', { color: DARK }));
  return out;
}

export const temple: MapDef = {
  id: 'temple',
  name: 'Moonlit Temple',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -68, y: 0, z: -26, yaw: Math.PI / 2 }, { x: 68, y: 0, z: 26, yaw: -Math.PI / 2 }],
  solids: [
    ...symmetric(solidsHalf, mirrorSolid),
    ...centre,
    ...boundary(W, D, 40),
  ],
  ramps: symmetric(halfRamps, mirrorRamp),
  plants: symmetric(plantsHalf, mirrorPlant),
  decor: scenery(),
  water: [...water, ...water.map(w => ({ ...w, x: -w.x, z: -w.z }))],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'temple summit', x: 4.8, y: 3 * TIER, z: 4.8 },
    { label: 'gate tower', x: -45, y: 5.5, z: -28 },
  ],
  env: {
    skyTop: 0x0a1430, skyBottom: 0x2c3c62, fog: 0x1f2c48, fogNear: 60, fogFar: 270,
    sun: { x: -0.35, y: 0.8, z: 0.45 }, sunColor: 0xb8c8ff, sunIntensity: 2.2,
    ambient: 0x7c8ec0, ambientGround: 0x2e3648, ambientIntensity: 1.8,
  },
  ghillie: false,
};
