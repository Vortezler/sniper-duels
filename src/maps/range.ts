// Gray-box test range: flat ground, a few walls, a thin plank wall and a tower with a ramp.
import { box, boundary, mirrorRamp, mirrorSolid, ramp, symmetric } from './kit';
import type { MapDef } from './types';

const half = [
  box(-30, 0, 0, 1, 2.2, 10, 'concrete'),
  box(-50, 0, 14, 6, 3, 0.4, 'concrete'),
  box(-15, 0, -18, 4, 1.1, 4, 'wood'),
  box(-40, 0, -25, 6, 6, 6, 'concrete'),
  box(-10, 0, 20, 0.1, 3, 6, 'plank'), // thin wall
];

export const range: MapDef = {
  id: 'range',
  name: 'Test Range',
  width: 160,
  depth: 120,
  killY: -8,
  spawns: [{ x: -65, y: 0, z: 0, yaw: Math.PI / 2 }, { x: 65, y: 0, z: 0, yaw: -Math.PI / 2 }],
  solids: [
    box(0, -1, 0, 160, 1, 120, 'grass'),
    ...symmetric(half, mirrorSolid),
    // Spawn screens so the spawns cannot see each other.
    box(-58, 0, 0, 1, 3, 8, 'concrete'),
    box(58, 0, 0, 1, 3, 8, 'concrete'),
    ...boundary(160, 120, 40),
  ],
  ramps: symmetric([ramp(-40, 0, -19, 6, 6, 6, 'N', 'concrete')], mirrorRamp),
  plants: [
    { kind: 'bush', x: -20, y: 0, z: 8, s: 2.5 },
    { kind: 'tree', x: 20, y: 0, z: -8, s: 9 },
  ],
  decor: [],
  water: [],
  firing: [],
  // Watch points for bots (the lanes where tests put targets); not places to walk to.
  high: [-60, -40, -20, 20, 40, 60].map(x => ({ x, y: 0, z: -40, label: `lane ${x}` })),
  env: {
    skyTop: 0x5b8fd6, skyBottom: 0xcfe3f5, fog: 0xcfe3f5, fogNear: 120, fogFar: 420,
    sun: { x: -0.5, y: 1, z: 0.3 }, sunColor: 0xfff2dd, sunIntensity: 2.2,
    ambient: 0xbcd6ff, ambientGround: 0x6b5a45, ambientIntensity: 1.1,
  },
  ghillie: false,
};
