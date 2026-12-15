# Sniper Duels

A first-person sniper free-for-all for [Game Hub](https://kumori1313.github.io/game-hub/), with computer players. Up to four people and as many bots as the host wants (up to 28), one bolt-action rifle each, seven maps, a dozen rifle skins, seven scopes and random weather. A head shot kills; two body or limb shots kill. The last player standing wins the round; first to 3, 5 or 10 rounds wins the match. Spawn points are random every round.

![Skyscrapers](docs/screenshots/1-skyscrapers.png)

| | |
| --- | --- |
| ![Jungle](docs/screenshots/2-jungle.png) | ![Desert Town](docs/screenshots/3-desert-town.png) |
| ![Frozen Harbour](docs/screenshots/5-frozen-harbour.png) | ![Red Canyon](docs/screenshots/6-red-canyon.png) |
| ![Moonlit Temple](docs/screenshots/7-moonlit-temple.png) | ![Rail Yard](docs/screenshots/8-rail-yard.png) |

## Playing

**Against the computer:** open [vortezler.github.io/sniper-duels](https://vortezler.github.io/sniper-duels/) and choose **Play against bots** (or go straight there with `?play=bot`). Pick the map, the winning score and how many bots (1–28). Nothing is sent over the network.

Bots play by the same rules and see only what a player could. Each one fights whoever it has spotted (everyone is everyone's enemy): it needs you in its field of view with nothing solid or leafy in between, takes longer to notice you far away, crouched or in a ghillie suit (and less time if you move or your scope glints at it), hears shots and nearby running, and aims with a reaction delay, a first error that settles and a little sway. Between fights it moves between firing spots on its side, and pushes forward if nothing happens for a while. Stand still in the open and expect to be shot within about 8 seconds of being spotted; moving between shots and using cover makes it miss a lot.

**With friends:** open **Sniper Duels lobbies** in Game Hub, create or join a lobby (up to four people), start the match, and everyone chooses **Open match**. The lobby creator picks the map, the winning score and how many bots join; their browser runs the match. Someone who leaves mid-match is out of it and the rest play on.

Everyone picks their own **rifle skin** and **scope** on the setup screen (or in the pause menu); the others see your skin on your rifle. Both are remembered in your browser. The scopes:

| Scope | Powers | Notes |
| --- | --- | --- |
| Standard | 4×, 8× | Duplex cross with drop marks. |
| Mil-dot | 4×, 8× | Dotted cross, a dot every 5 milliradians (0.5 m at 100 m) for holding off into the wind; hollow-dot drop marks. |
| Hunter 12× | 6×, 12× | Fine cross. Sees farthest, and its glint is the biggest. |
| Reflex 2× | 2× | Red dot in wide glass. Never glints. |
| Prism 3× | 3× | Amber chevron with drop ticks. Never glints. |
| Thermal 4× | 4× | People show white-hot on a grey world, and fog, rain, snow and dust hardly hide them. |
| Night vision 4× | 4× | Brightens everything, green and grainy: good on Moonlit Temple and in storms. |

Scopes of 4× and more glint when they point at you; 2× and 3× never do.

The host can turn on **random weather** (on by default) and allow events to overlap. Most rounds get one or two events, each lasting 30–55 s and fading in and out, chosen to suit the map:

- **Heavy wind** (9–15 m/s, gusting) pushes bullets sideways: about 0.4 m at 100 m and 0.85 m at 150 m in a 12 m/s crosswind, so aim into it. The arrow at the top left shows where the wind blows relative to your view, and dust streaks blow with it.
- **Fog** (visibility about 55 m), **rainstorm** (about 105 m, with lightning and thunder), **blizzard** (about 48 m) and **sandstorm** (about 62 m) hide players and scope glint, and the last three also bring wind. Bots cannot see through them either.

When you are hit, a red arc around the middle of the screen points to the shooter for a couple of seconds.

| Input | Action |
| --- | --- |
| WASD | Move |
| Space | Jump |
| Shift | Crouch |
| C | Slide (while running) |
| Left click | Fire |
| Right click | Scope: each power of your scope, then off |
| R | Reload |
| Esc | Pause: sensitivity (separate for the scope), field of view, volume, full screen, rifle skin, scope, leave |

The game goes full screen when you click to play (you can turn that off in the pause menu). In Chrome and Edge it also holds on to keys like Ctrl+W while full screen, so they cannot close the tab; inside Game Hub's frame the browser may not allow that, which is why crouch is on Shift rather than Ctrl.

A slide is a quick burst of speed in a crouch: tap C while running. It lasts under a second, you can steer a little and jump out of it keeping the speed, and then it needs 1.6 s before the next one.

The rifle fires an 800 m/s bullet (100 m in an eighth of a second) that drops under a game gravity stronger than real, so range still matters: about 0.4 m at 100 m and 0.9 m at 150 m. The scope's marks show where to hold for 100, 150 and 200 m. Scoped and standing still, shots are exact; hip fire, moving and jumping spread them. Each shot cycles the bolt for 1.3 s, and you stay in the scope while it cycles: the view kicks, shakes as the bolt is worked, and you hear the case land. The magazine holds 3 and takes 2.5 s to reload (which drops the scope). A round lasts two minutes, plus 15 s for each player beyond two (at most four minutes); if time runs out, or the last players go down together, the round is replayed.

You can tell where the other player is from the glint of their scope when it points your way, the muzzle flash, a faint bullet trail, the shot's sound (delayed by distance), footsteps up close and the crack of a near miss. There are no name tags or outlines. On Jungle everyone wears a ghillie suit. When you are killed you watch your killer, then whoever is still alive.

![Scope](docs/screenshots/4-scope.png)

### Maps

- **Skyscrapers**: rooftops at different heights joined by planks, beams and a crane jib. The gaps are lethal.
- **Jungle**: dense trees and brush, wooden cabins, watchtowers, a rock outcrop and a shallow river. Short sightlines with a few long lanes.
- **Desert Town**: adobe houses with roof access, a market street and a pump house with a water tank in the middle.
- **Frozen Harbour**: snowy quays either side of a frozen bay, with an icebreaker locked in the ice in the middle (gangways to the deck, stairs to the bridge roof). Container stacks, a warehouse and a boathouse with roof stairs, and a dock crane whose cab is reached by a walkway from the top container.
- **Red Canyon**: a dry riverbed between red-rock ledges and high mesas. Cliff trails climb between levels, two rope bridges and a stone arch over a central pillar cross the canyon, and the mesas hold a mining camp with a lookout.
- **Moonlit Temple**: ruins at night. A stepped pyramid with a shrine on top, colonnades, a reflecting pool, a gate tower, a side temple and a walled courtyard each side, lit by braziers.
- **Rail Yard**: five tracks at dusk, crowded with boxcars, flatcars, tankers and gondolas (you can shoot under a boxcar but not crawl under it), a footbridge over every track in the middle, and a station, signal box, coal hopper and water tower each side.
- **Rotate**: a different map each round.

## How it works

The lobby creator's browser is the authority. It runs the simulation (and the bots) at 64 ticks a second, driven by a Web Worker so a background tab keeps time, and resolves every shot. Each guest predicts its own movement, shows the other players about 100 ms in the past, and sends aim and fire requests; the host checks the guest's shots against where the host was when the guest fired (up to 200 ms back). Bullets are simulated points tested as segments each tick, so they cannot pass through thin walls or heads. Hitboxes are analytic shapes that match the visible model.

Game Hub opens the game in an iframe and hands it a `MessagePort` and the member list. The host connects to each guest directly over WebRTC; if that fails, packets go through Game Hub's Supabase Realtime relay at about 13 messages a second each way (one host broadcast that every relayed guest reads). The game never sees the hub's Supabase session or user ids, only opaque member keys.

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

Open up to three guest tabs. Add `lag=75` (one-way milliseconds), `loss=0.05` and `relay=1` (relay send rates) to every tab to imitate a real network, and `room=<name>` to run more than one room. The host also gets a gray-box **Test Range** map.

To try the Game Hub launch path without a backend, `npm run fake-hub` serves a stand-in lobby page on `http://127.0.0.1:4175/game-hub/` that opens the game in 2–4 frames (`?players=4`) and does the hub's part (handshake, connection setup, relay and roster updates). Add `&relay=1` to force the relay.

| Command | What it does |
| --- | --- |
| `npm test` | Ballistics, rules, simulation and map tests (Vitest) |
| `npm run check:maps` | Map checks: spawn distance and sightlines, firing spots, reachability |
| `npm run bot:duel` | Bot measurements: time to kill a still, strafing or crouched target at 40/80/120 m, and walks on each map (`-- --maps` for the walks only) |
| `npm run test:browser` | Browser tests over the local transport: two and three people with bots, every map, bot play, skins (Playwright; uses Edge on Windows) |
| `PERF=1 npx playwright test perf` | Draw calls, triangles and frame rate per map |
| `npm run build` | Type check and production build into `dist/` |

The Game Hub side (rooms, signaling, relay, catalog entry) lives in the Game Hub repository; see its `docs/sniper-duels.md`.

### Layout

```
src/
  main.ts  game.ts  audio.ts  input.ts  style.css
  shared/   constants and types
  sim/      world, physics (Rapier), ballistics, rules, random spawns, tick worker, bots and their walking graph
  net/      transport, Game Hub launch, WebRTC/relay peer, local dev and offline transports, packets
  maps/     map kit and the seven maps (plus the test range)
  render/   scene, textures, rifle and skins, player model, glint, effects
  ui/       HUD, scope, setup, results, settings, skin picker
scripts/    check-maps, bot-duel, fake-hub, security-policy
tests/      Vitest tests; tests/browser for Playwright
```

## License

MIT, see [LICENSE](LICENSE). Third-party code and assets are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
