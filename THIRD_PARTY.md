# Third-party code and assets

## Bundled libraries

| Package | Version | License | Use |
| --- | --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) | 0.187.0 | MIT | Rendering, GLTF loading |
| [@dimforge/rapier3d-compat](https://github.com/dimforge/rapier.js) | 0.21.0 | Apache-2.0 | Character movement and world ray casts |

The production build writes the full license texts of bundled packages to `dist/.vite/license.md`.
Development tools (TypeScript, Vite, Vitest, Playwright, tsx) are not shipped.

## Counter-Attack Web

Copyright (c) 2026 CS Web contributors, MIT License ([licenses/Counter-Attack-Web-LICENSE.txt](licenses/Counter-Attack-Web-LICENSE.txt)).
Parts were copied and then trimmed or changed; each file says so at the top.

| Here | From Counter-Attack Web | What was kept |
| --- | --- | --- |
| `src/sim/physics.ts` | `src/sim/Physics.ts` | Rapier character controller settings, crouch-under-ceiling check |
| `src/sim/rules.ts`, `src/shared/constants.ts` | `src/sim/rules.ts`, `src/sim/player.ts` | Ground and air acceleration, friction, jump and crouch numbers |
| `src/net/peer.ts` | `src/hub/peer-match.ts` | WebRTC setup through the hub port, relay fallback (message types renamed to `sniper-duels-*`) |
| `src/render/rifle.ts` | `src/gunModels.ts` (`awp` entry) | Fit of the rifle model: length, axis, muzzle and grip |
| `scripts/security-policy.mjs` | `scripts/security-policy.mjs` | Content-Security-Policy helper, `'wasm-unsafe-eval'` for Rapier |

The guest prediction and reconciliation in `src/game.ts` follow the approach of Counter-Attack Web's
`src/hub/guest-motion.ts` (replay unacknowledged commands on the host's state, smooth the correction).

## Assets

| File | Author | License |
| --- | --- | --- |
| `public/models/bolt_action_sniper_rifle.glb` | Polyy ("Guns" pack), via Counter-Attack Web | CC0 1.0 ([public/models/LICENSE-polyy-guns.txt](public/models/LICENSE-polyy-guns.txt)) |

Everything else (maps, textures, player model, effects, sounds) is generated in code in this repository.
