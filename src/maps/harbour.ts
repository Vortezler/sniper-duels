// Frozen Harbour: two snowy quays either side of a frozen bay, with an icebreaker locked in
// the ice in the middle (gangways up to its deck, stairs to the bridge roof). Each quay has a
// warehouse and a boathouse with roof stairs, a container yard stacked two high and a dock
// crane whose cab is reached by a walkway from the top container. Side B is side A turned
// 180° about the centre.
import { box, boundary, container, cyl, mirrorPlant, mirrorRamp, mirrorSolid, mirrorSpot, peak, pine, ramp, rng, span, stairBlock, symmetric } from './kit';
import type { FiringSpot, MapDef, Plant, Ramp, Solid } from './types';

const W = 160, D = 120;
const ICE = -0.8; // the frozen bay sits below the quays
const DECK = 3.0; // the icebreaker's deck
const BRIDGE = 6.2; // top of its bridge
const CAB = 10.6; // crane platform
const C = 2.6; // container height

const red = 0xa8382c, blue = 0x2e5d9c, green = 0x3b7a48, orange = 0xc9822c, grey = 0x8a8f94, purple = 0x6e3f84;

const warehouse = stairBlock(-50, -32, 14, 10, 5, 'container', 'n', { color: 0x9aa3a8, roof: 'metal', roofColor: 0x6f777c, parapet: 0.9, stairMat: 'metal', stairColor: 0x55595d });
const boathouse = stairBlock(-62, 10, 10, 16, 4, 'brick', 'e', { roof: 'roof', parapet: 0.9, stairMat: 'wood', stairColor: 0x6b5238 });

// Container yard: two side by side, a third stacked on the east one; ramps up each level.
const yard = { lowA: { x: -36, z: 22, w: 2.5, d: 12, h: C }, top: { x: -33.5, z: 25, w: 2.5, d: 6, h: 2 * C } };
const platform = { x: -27, z: 39, w: 8, d: 8, h: CAB };

const half: Solid[] = [
  // Quay: snow over the land west of the bay, a concrete edge and bollards.
  box(-53, -1, 0, 62, 1, D + 8, 'snow'),
  box(-22.4, -1, 0, 0.8, 1.02, D + 8, 'concrete', { color: 0x9a9fa4 }),
  ...[-48, -30, -12, 6, 26, 44].map(z => cyl(-23.2, 0, z, 0.5, 0.7, 'metal', { color: 0x2c2f33 })),

  ...warehouse.solids,
  ...boathouse.solids,

  // Container yard.
  container(-36, 0, 22, 'z', 12, red),
  container(-33.5, 0, 22, 'z', 12, blue),
  container(-33.5, C, 25, 'z', 6, green),
  container(-44, 0, 34, 'x', 12, orange),
  container(-44, C, 34, 'x', 6, grey),
  container(-46, 0, -4, 'z', 6, purple),
  container(-38, 0, -14, 'x', 12, green),
  container(-58, 0, -16, 'x', 6, red),
  container(-70, 0, 26, 'z', 12, blue),

  // Dock crane: four legs, the platform with its machine house, and the boom over the bay.
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(platform.x + a * 3.6, 0, platform.z + b * 3.6, 0.8, CAB - 0.6, 0.8, 'metal', { color: 0xd6a62a })),
  box(platform.x, CAB - 0.6, platform.z, platform.w, 0.6, platform.d, 'metal', { color: 0xd6a62a }),
  box(platform.x - 2.2, CAB, platform.z + 1.5, 3, 2.4, 4, 'metal', { color: 0xc23b2b }),
  box(platform.x + 3.8, CAB, platform.z - 3.8, 0.2, 1, 0.2, 'metal', { color: 0x333333 }),
  box(-12, CAB - 0.4, platform.z, 22, 0.8, 1.2, 'metal', { color: 0xd6a62a }),
  span(yard.top, -33.5, 26.5, platform, -27, 38, 1.6, 'metal', 0x55595d),

  // Fuel tanks (cover, not climbable) and crates along the quay.
  cyl(-62, 0, 44, 6, 5, 'metal', { color: 0xb9bec2 }),
  cyl(-54, 0, 50, 5, 4.2, 'metal', { color: 0xa9aeb2 }),
  box(-26, 0, -10, 1.2, 1.2, 1.2, 'wood', { color: 0x8f7048 }),
  box(-26.4, 0, -8.6, 1.2, 1.2, 1.2, 'wood', { color: 0x8a6a44, rot: 0.3 }),
  box(-26.2, 1.2, -9.4, 1, 1, 1, 'wood', { color: 0x977650 }),
  box(-28, 0, 8, 3, 1.1, 1.4, 'wood', { color: 0x7a5c3a }),
  box(-40, 0, -40, 4, 1.2, 1.2, 'concrete', { color: 0xb0b4b8 }),
  box(-66, 0, -44, 1.2, 1.2, 4, 'concrete', { color: 0xb0b4b8 }),

  // Snow banks, low enough to vault.
  box(-56, 0, -4, 6, 0.9, 2.5, 'snow', { rot: 0.2 }),
  box(-30, 0, 48, 5, 1.0, 2.2, 'snow', { rot: -0.3 }),
  box(-70, 0, 0, 2.5, 1.0, 6, 'snow', { rot: 0.1 }),

  // On the ice: a fishing shack (roof reached from a crate), pressure ridges, a frozen boat.
  box(-14, ICE, 30, 3, 2.2, 3, 'wood', { color: 0x7a4a32 }),
  box(-14, ICE, 32.2, 1.2, 1.1, 1.2, 'wood', { color: 0x8f7048 }),
  box(-12, ICE, -26, 7, 1.0, 1.6, 'ice', { rot: 0.5 }),
  box(-16, ICE, 6, 1.6, 0.9, 6, 'ice', { rot: -0.3 }),
  box(-9, ICE, 48, 5, 1.3, 2, 'wood', { color: 0x3c5a6e, rot: 0.25 }),
  box(-17, ICE, -44, 2.2, 1.6, 2.2, 'ice', { rot: 0.8 }),

  // Gangway pier: a stub from the quay out to the ship's west gangway.
  box(-17, ICE, -9, 10, -ICE, 2, 'plank'),
];

const halfRamps: Ramp[] = [
  ...warehouse.ramps,
  ...boathouse.ramps,
  // Container yard: ground to the low row, low row to the stacked one.
  ramp(-36, 0, 16 - 2.35, 2.5, C, 4.7, 'S', 'metal', 0x55595d),
  ramp(-33.5, C, 22 - 2.35, 2.5, C, 4.7, 'S', 'metal', 0x55595d),
  // Gangway from the pier (at quay level) up to the deck.
  ramp(-8, 0, -9, 8, DECK, 2, 'E', 'metal', 0x55595d),
];

// The icebreaker: a hull frozen in the bay, the bridge in the middle with stairs on both ends.
const centre: Solid[] = [
  box(0, ICE - 0.4, 0, 8, DECK - ICE + 0.4, 30, 'metal', { color: 0x8a2d26 }),
  box(0, ICE - 0.4, 15.8, 5.6, DECK - ICE + 0.4, 1.6, 'metal', { color: 0x8a2d26 }),
  box(0, ICE - 0.4, -15.8, 5.6, DECK - ICE + 0.4, 1.6, 'metal', { color: 0x8a2d26 }),
  box(0, DECK, 0, 5, BRIDGE - DECK - 0.25, 6, 'metal', { color: 0xe4e2da }),
  box(0, BRIDGE - 0.25, 0, 5.4, 0.25, 6.4, 'metal', { color: 0x5a5e62 }),
  box(0, DECK + 1.6, 0, 5.05, 0.9, 6.05, 'glass'),
  // Funnel and mast on the bridge roof: cover up there.
  cyl(1.4, BRIDGE, 1.6, 1.6, 2.6, 'metal', { color: 0x2b2b2b }),
  cyl(-1.4, BRIDGE, -1.6, 1.6, 2.6, 'metal', { color: 0x2b2b2b }),
  // Hatches and winches on deck.
  box(0, DECK, 11, 3.6, 0.9, 3, 'metal', { color: 0x4a5056 }),
  box(0, DECK, -11, 3.6, 0.9, 3, 'metal', { color: 0x4a5056 }),
  box(2.6, DECK, -6.5, 1.4, 1.2, 1.4, 'metal', { color: 0x6b7076 }),
  box(-2.6, DECK, 6.5, 1.4, 1.2, 1.4, 'metal', { color: 0x6b7076 }),
  // Ice: the bay between the quays.
  box(0, ICE - 1, 0, 44, 1, D + 8, 'ice'),
];
const centreRamps: Ramp[] = [
  ramp(0.8, DECK, 3 + 2.9, 1.5, BRIDGE - DECK, 5.8, 'N', 'metal', 0x55595d),
  ramp(-0.8, DECK, -3 - 2.9, 1.5, BRIDGE - DECK, 5.8, 'S', 'metal', 0x55595d),
];

const spots: FiringSpot[] = [
  { side: 0, label: 'warehouse roof', x: -50, y: 5, z: -31 },
  { side: 0, label: 'boathouse roof', x: -63, y: 4, z: 10 },
  { side: 0, label: 'container row', x: -36, y: C, z: 25 },
  { side: 0, label: 'stacked container', x: -33.5, y: 2 * C, z: 25 },
  { side: 0, label: 'crane cab', x: -24.5, y: CAB, z: 38 },
  { side: 0, label: 'icebreaker deck', x: -2.5, y: DECK, z: -9 },
  { side: 0, label: 'bridge roof', x: 1.2, y: BRIDGE, z: -1.2 },
  { side: 0, label: 'fishing shack roof', x: -14, y: ICE + 2.2, z: 29.5 },
  { side: 0, label: 'quay crates', x: -28.6, y: 0, z: -11 },
  { side: 0, label: 'fuel tanks', x: -57, y: 0, z: 40 },
];

const plantsHalf: Plant[] = [];
const solidsHalf = [...half];
{
  const r = rng(11);
  for (const [x, z] of [[-76, -50], [-72, -40], [-78, 40], [-74, 52], [-60, -54], [-48, 56], [-78, -8], [-66, 56]] as const) {
    const p = pine(x, z, 7 + r() * 5, 0, 0x2f4d3a);
    solidsHalf.push(p.solid);
    plantsHalf.push(p.plant);
  }
  for (let k = 0; k < 8; k++) plantsHalf.push({ kind: 'bush', x: -78 + r() * 50, y: 0, z: -56 + r() * 112, s: 0.8 + r() * 0.8, color: 0xc8d4dc });
}

function scenery(): Solid[] {
  const r = rng(4);
  const out: Solid[] = [box(0, -1.4, 0, 700, 0.5, 700, 'ice', { color: 0xd8e6ee })];
  // Icebergs out on the frozen sea and snowy mountains behind the town.
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, dist = 110 + r() * 110, s = 6 + r() * 18;
    out.push(box(Math.cos(a) * dist, -1, Math.sin(a) * dist, s, s * (0.5 + r() * 0.8), s * (0.6 + r()), 'ice', { rot: r() * Math.PI, color: 0xeef6fa }));
  }
  for (let i = 0; i < 12; i++) {
    const z = -170 + i * 30 + r() * 10, s = 45 + r() * 45;
    out.push(...peak(-190 - r() * 50, z, s, 0x6f777e, r, { mat: 'snow', color: 0xf2f6f8 }));
    out.push(...peak(190 + r() * 50, -z, s, 0x6f777e, r, { mat: 'snow', color: 0xf2f6f8 }));
  }
  // A lighthouse at each end of the bay, beyond the fence.
  for (const s of [-1, 1]) {
    out.push(cyl(0, -1, s * 82, 5, 16, 'concrete', { color: 0xf2f2ee }));
    out.push(cyl(0, 15, s * 82, 3, 3, 'glow'));
    out.push(cyl(0, 18, s * 82, 4, 0.6, 'metal', { color: 0xa8302a }));
  }
  return out;
}

export const harbour: MapDef = {
  id: 'harbour',
  name: 'Frozen Harbour',
  width: W,
  depth: D,
  killY: -8,
  spawns: [{ x: -68, y: 0, z: -30, yaw: Math.PI / 2 }, { x: 68, y: 0, z: 30, yaw: -Math.PI / 2 }],
  solids: [
    ...symmetric(solidsHalf, mirrorSolid),
    ...centre,
    ...boundary(W, D, 40),
  ],
  ramps: [...symmetric(halfRamps, mirrorRamp), ...centreRamps],
  plants: symmetric(plantsHalf, mirrorPlant),
  decor: scenery(),
  water: [],
  firing: symmetric(spots, mirrorSpot),
  high: [
    { label: 'crane cab', x: -25, y: CAB, z: 40 },
    { label: 'bridge roof', x: 1.5, y: BRIDGE, z: -2.5 },
  ],
  env: {
    skyTop: 0x86a9cc, skyBottom: 0xe6edf3, fog: 0xdbe4ec, fogNear: 70, fogFar: 300,
    sun: { x: 0.6, y: 0.45, z: -0.4 }, sunColor: 0xfff0dc, sunIntensity: 2.3,
    ambient: 0xdde8f5, ambientGround: 0x8c9aab, ambientIntensity: 1.15,
  },
  ghillie: false,
};
