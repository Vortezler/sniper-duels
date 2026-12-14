# Sniper Duels

A first-person, one-against-one sniper duel for [Game Hub](https://kumori1313.github.io/game-hub/), with a computer opponent for practice. Two players, one bolt-action rifle each, three maps. A head shot kills; two body or limb shots kill; falling off the map scores for the other player. First to 3, 5 or 10 wins.

![Skyscrapers](docs/screenshots/1-skyscrapers.png)

| | |
| --- | --- |
| ![Jungle](docs/screenshots/2-jungle.png) | ![Desert Town](docs/screenshots/3-desert-town.png) |

## Playing

**Against the computer:** open [vortezler.github.io/sniper-duels](https://vortezler.github.io/sniper-duels/) and choose **Play against a bot** (or go straight there with `?play=bot`). You pick the map and score as usual. Nothing is sent over the network.

The bot plays by the same rules and sees only what a player could: it needs you in its field of view with nothing solid or leafy in between, takes longer to notice you far away, crouched or in a ghillie suit (and less time if you move or your scope glints at it), hears shots and nearby running, and aims with a reaction delay, a first error that settles and a little sway. Between fights it moves between firing spots on its side, and pushes forward if nothing happens for a while. Stand still in the open and expect to be shot within about 8 seconds of being spotted; moving between shots and using cover makes it miss a lot.

**Against a friend:** open **Sniper Duels lobbies** in Game Hub, create or join a lobby, start the match, and both players choose **Open match**. The lobby creator picks the map and the winning score in the game; their browser runs the match.

| Input | Action |
| --- | --- |
| WASD | Move |
| Space | Jump |
| Ctrl or C | Crouch (Ctrl+W closes the tab in most browsers; use C while moving forward) |
| Left click | Fire |
| Right click | Scope: off → 4× → 8× |
| R | Reload |
| Esc | Pause: sensitivity (separate for the scope), field of view, volume, leave |

The rifle fires a 300 m/s bullet that drops under gravity. The scope's marks show where to hold for 50, 100 and 150 m. Scoped and standing still, shots are exact; hip fire, moving and jumping spread them. Each shot cycles the bolt for 1.3 s; the magazine holds 5 and takes 2.5 s to reload. A round lasts up to two minutes; a draw is replayed.

You can tell where the other player is from the glint of their scope when it points your way, the muzzle flash, a faint bullet trail, the shot's sound (delayed by distance), footsteps up close and the crack of a near miss. There are no name tags or outlines. On Jungle both players wear ghillie suits.

![Scope](docs/screenshots/4-scope.png)

### Maps

- **Skyscrapers**: rooftops at different heights joined by planks, beams and a crane jib. The gaps are lethal.
- **Jungle**: dense trees and brush, wooden cabins, watchtowers, a rock outcrop and a shallow river. Short sightlines with a few long lanes.
- **Desert Town**: adobe houses with roof access, a market street and a pump house with a water tank in the middle.
- **Rotate**: a different map each round.

## How it works

The lobby creator's browser is the authority. It runs the simulation at 64 ticks a second, driven by a Web Worker so a background tab keeps time, and resolves every shot. The guest predicts its own movement, shows the opponent about 100 ms in the past, and sends aim and fire requests; the host checks the guest's shots against where the host was when the guest fired (up to 200 ms back). Bullets are simulated points tested as segments each tick, so they cannot pass through thin walls or heads. Hitboxes are analytic shapes that match the visible model.

Game Hub opens the game in an iframe and hands it a `MessagePort`. The two browsers connect directly over WebRTC; if that fails, packets go through Game Hub's Supabase Realtime relay at about 13 messages a second each way. The game never sees the hub's Supabase session.

Design decisions and departures from the original plan are in [DECISIONS.md](DECISIONS.md).

## Development

Node 22.12 or later.

```sh
npm ci
npm run dev        # http://127.0.0.1:5179/sniper-duels/
```

Without Game Hub, open two tabs of the dev server:

- `http://127.0.0.1:5179/sniper-duels/?dev=local&host=1&name=Ana` (host)
- `http://127.0.0.1:5179/sniper-duels/?dev=local&name=Bo` (guest)

Add `lag=75` (one-way milliseconds), `loss=0.05` and `relay=1` (relay send rates) to both to imitate a real network, and `room=<name>` to run more than one pair. The host also gets a gray-box **Test Range** map.

To try the Game Hub launch path without a backend, `npm run fake-hub` serves a stand-in lobby page on `http://127.0.0.1:4175/game-hub/` that opens the game twice and does the hub's part (handshake, connection setup and relay). Add `?relay=1` to force the relay.

| Command | What it does |
| --- | --- |
| `npm test` | Ballistics, rules, simulation and map tests (Vitest) |
| `npm run check:maps` | Map checks: spawn distance and sightlines, firing spots, reachability |
| `npm run bot:duel` | Bot measurements: time to kill a still, strafing or crouched target at 40/80/120 m, and walks on each map |
| `npm run test:browser` | Two-player browser tests over the local transport (Playwright; uses Edge on Windows) |
| `PERF=1 npx playwright test perf` | Draw calls, triangles and frame rate per map |
| `npm run build` | Type check and production build into `dist/` |

The Game Hub side (rooms, signaling, relay, catalog entry) lives in the Game Hub repository; see its `docs/sniper-duels.md`.

### Layout

```
src/
  main.ts  game.ts  audio.ts  input.ts  style.css
  shared/   constants and types
  sim/      world, physics (Rapier), ballistics, rules, tick worker, bot and its walking graph
  net/      transport, Game Hub launch, WebRTC/relay peer, local dev and offline transports, packets
  maps/     map kit and the three maps (plus the test range)
  render/   scene, textures, rifle, player model, glint, effects
  ui/       HUD, scope, setup, results, settings
scripts/    check-maps, bot-duel, fake-hub, security-policy
tests/      Vitest tests; tests/browser for Playwright
```

## License

MIT, see [LICENSE](LICENSE). Third-party code and assets are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
