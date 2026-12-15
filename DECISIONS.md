# Decisions

Choices made while building that the build plan left open, or where the build differs from it.
Each entry says why.

## Scaffold

- **Repository layout** follows the plan. `maps/` also has `kit.ts` (mirroring helpers), `range.ts`
  (the gray-box test map) and `index.ts` (registry).
- **No Supabase client in the game.** The hub keeps the session and relays through the
  `MessagePort`, so the game's Content-Security-Policy allows only its own origin
  (`connect-src 'self'`). The CS Web policy helper was copied and trimmed accordingly; it keeps
  `'wasm-unsafe-eval'` for Rapier.
- **`tsx`** (also used by CS Web) runs `scripts/check-maps.ts`.
- **Preview port** is `4179` (dev stays `5179`).

## Simulation

- **Hitboxes are analytic** (sphere head, capsule torso, legs and arms) in `sim/ballistics.ts`
  instead of Rapier sensors as in CS Web. The host keeps 40 ticks of poses and tests a guest's
  bullet against an earlier pose for lag compensation, which is simpler and exact with analytic
  shapes. Rapier still handles character motion and world ray casts.
- **Players do not collide with each other.** With two players on large maps it rarely matters,
  and it removes a source of prediction jitter on the guest.
- **Movement** uses CS Web's acceleration and friction, with a run speed of 240 units (6.1 m/s)
  and 110 units scoped, a little faster than CS Web's sniper speeds because the maps are about
  160 × 120 m.
- **Bullets fire from the eye**, not the muzzle, so the drop marks are exact. The visible trail
  starts at the muzzle and joins the true path within a few metres.
- **Spread** is a deterministic hash of the match seed, player and shot id, so the guest's
  instant trail matches what the host resolves.
- **Scope after a shot.** Firing drops the scope to hip view for the 1.3 s bolt cycle; the
  scope comes back on its own at the level the player had chosen. Reloading also drops the
  scope; it stays off afterwards until the player presses right click.
- **Empty magazine** reloads automatically once the bolt has cycled.
- **Same-tick deaths** (both players killed by bullets resolved on the same tick, or both fall)
  are a draw and the round is replayed, like the two-minute draw. A bullet still in flight when
  a round ends does nothing.
- **Rotate** changes map every round in the order Skyscrapers, Jungle, Desert Town, Frozen Harbour, Red Canyon, Moonlit Temple, Rail Yard.
- **Lag compensation rewind** is the guest's measured round trip plus the 100 ms interpolation
  delay, capped at 200 ms.

## Maps

- **Built from code, not downloaded packs.** Each map is a list of boxes, cylinders, wedges and
  instanced plants with procedural canvas textures (`src/maps/*.ts`, `src/render/textures.ts`).
  That keeps the download small, needs no third-party art licences, and lets `check-maps`
  reason about the exact collision geometry. CC0 packs (Kenney, Quaternius) were considered and
  left out.
- **Mirror symmetry.** Every map is written as one half and turned 180° about the centre for the
  other half, so neither side has an advantage.
- **Skyscrapers** is rooftops only. Roofs are 22–40 m up and joined by planks, beams and a crane
  jib; the street is below the kill height (15 m), so falling off scores for the opponent. The
  centre tower is the high point with a route up from each side.
- **Jungle** is split by a shallow river (wade it, cross the footbridge or a log). Cabins, a
  watchtower each side (ramps on two sides) and a rock outcrop give hard cover; trees have solid
  trunks and leaf crowns that hide but do not stop bullets. Green fog from 30 m. Ghillie suits.
- **Desert Town** has flat-roofed adobe houses with an outside stair to each roof, a market
  street through the middle and a pump house with a water tank in the centre (stairs on two
  sides). Warm haze to 350 m.
- **check-maps** (`npm run check:maps`, also run by `tests/maps.test.ts`) checks: map size;
  spawns 60–150 m apart; no sightline between spawns (also one step to either side), counting
  solids and plant crowns; at least 8 firing spots per side; and that both spawns can reach
  each other, every firing spot and every listed high spot on a 1 m walk grid that allows
  slopes, 0.45 m steps, jumps up to 1.15 m, drops and short gap jumps. Two routes to each high
  spot were checked by hand.
- **Walkways** (`span` in `kit.ts`) are cut where they leave one roof and reach the next so they
  meet each roof flush; the helper refuses slopes over 38°.
- **Map colours** tint the texture as plain 0–1 factors rather than sRGB, so mid tints shade the
  texture instead of darkening it to a quarter.

## Networking checks

- Checked in two local tabs (`?dev=local`, `lag=75` each way = 150 ms round trip, `loss=0.05`):
  a full first-to-3 Rotate match across all three maps, with head and body kills from both
  sides (guest kills go through lag compensation). Measured round trip 0.16 s.
- With `relay=1` (hub relay rates) each side sends 12.7 packets a second, under the hub relay's
  14 a second budget; the largest packet was 370 characters.
- **A guest reload reconnects** to the running match (the hub keeps the seat on a frame reload;
  the local dev transport now does the same). The guest takes the host's round, ammo and shot
  counter from the next snapshot, so its next shot is accepted. A host reload, or either
  player choosing to leave, ends the match, as in CS Web.

## Hub integration

- **Hub branch `add-sniper-duels`** is a separate git worktree (`Game-Hub-sniper-duels`) cut from
  the hub's `main`, because the main checkout had uncommitted Prop Hunt work on another branch.
  It is committed locally only; pushing it and opening the pull request wait for the go-ahead.
- **No local Supabase run.** Docker is not installed on this machine, so the migration,
  `npm run test:sniper-duels` and the hub browser spec were written but not run. The hub's own
  unit tests pass and the hub builds with the flag on (the CSP `frame-src` lists the game).
- **Fake hub harness** (`npm run fake-hub`, `scripts/fake-hub.mjs`) stands in for the lobby page
  on the allowed local hub origin `http://127.0.0.1:4175`. It does the hub's half of the launch
  handshake, passes connection setup between the two frames and relays packets with the hub
  relay's checks and rate limit. With it, both a direct WebRTC match and a relay match (`?relay=1`)
  started, and a guest frame reload rejoined the running match on both, with nothing dropped by
  the rate limit.
- **Catalog ships with `playable=false`**, as the plan says; a later migration enables it.
- **The game answers the hub only after physics has loaded**, so a quick reconnect cannot open
  the connection before the game listens (found with the harness: a stale "Connecting" banner).

## Bot mode (added after the plan)

The plan made Sniper Duels two-player only. After the first release, bot play was asked for on the GitHub Pages site, so opening the game directly (not from a Game Hub lobby) now offers **Play against a bot**.

- **Where it runs.** The page is the host; an `OfflineTransport` sends nothing and the bot fills seat 1 inside the host simulation (`src/sim/bot.ts`), so it is bound by exactly the rules a guest is: same movement, bolt, reload, spread and `fire` checks. It gets no lag compensation (it is not behind). Game Hub matches are unchanged.
- **Senses, not cheats.** It sees the player only inside its field of view (62° half-angle, 20° scoped) along a clear line from its eye to the player's head or chest that no solid and no foliage sphere crosses. Noticing builds up over time: slower with distance, crouching and ghillie suits; faster when the player moves or their scope glints at it. It hears shots (with about 7 m of error), being hit, and running within 16 m.
- **Aim.** A reaction delay of 0.45–0.85 s, then a first error of 2.4° that settles with a 0.75 s time constant, plus a 0.28° sway that never settles. It fires when within 0.3 m of the aim point (0.18 m for the head), leads 75% of the target's motion, holds over for drop with the same `holdAngle` the scope marks use, and stands still first so its shot is exact, as a player's would be.
- **Difficulty.** Measured with `npm run bot:duel` (12 runs each on the test range): a player standing in the open is killed in a median of 7–9 s at 40–120 m; a player strafing between shots survives most duels at 80 m and beyond. The request was "not too hard, not too easy"; these numbers are the tuning target, set in the `BOT` constants.
- **Moving.** A walking graph (`src/sim/nav.ts`): 1 m cells, floors found by down-casts against the physics world, links for walking (a 0.45 m step, or a ramp with floor all the way), jumping up to 1.1 m and dropping. Columns and links are built a slice per tick so route searches never stall a frame (worst tick under 6 ms in the measurements). Near drops it slows down and keeps away from open sides; it skips spots that are a long way round, hops when stuck and replans. No falls in 30 measured Skyscrapers rounds.
- **Behaviour.** Walk to a firing spot on its side, watch the far side's spots and high points for 6–12 s (sometimes crouched, sometimes scoped), move on. After 45 s without contact it also considers spots on the far side, after 80 s only those, so rounds do not stall into draws.

## Free-for-all, more players and bots (added after the plan)

Asked for: random spawns each round on every map, a choice of how many bots and players to face, at most 4 real players from Game Hub and as many bots as the host wants.

- **Free-for-all.** With more than two players there are no sides, so the duel's rules became: last player standing wins the round (+1), timeout or everyone down together replays it, first to the target wins. Slot 0 is the host, then the other people in Game Hub's order, then the bots.
- **Bots: up to 28, not unlimited.** The protocol carries at most 32 slots (4 people + 28 bots). Past that a 160 × 120 m map has no room to spawn everyone apart, snapshots outgrow the hub relay's 16 000-character envelope, and the host's bots cost more than a tick allows. Measured with 28 bots: under 0.3 ms a tick on average for all of them, worst tick about 8 ms.
- **Random spawns** (`src/sim/spawns.ts`). Candidates are the map's spawns and firing spots plus open floor 4 and 8 m around them that passes the same standing checks the map checks use. Each round picks spread-out spots (farthest first, with some randomness), preferring ones out of sight of each other, and faces each player toward the middle.
- **People leaving.** A guest who leaves mid-match is dropped from the match ("X left") and the rest play on; if that leaves one player, they take the round. Late joiners wait for the next match.
- **Round length** grows with the number of players: 120 s plus 15 s per player beyond two, at most 240 s.
- **Game Hub** rooms hold 2–4 people. The hub gives the game opaque member keys (a hash of lobby and user), never user ids; setup messages and relay packets arrive tagged with the sender's key. The host connects to each guest separately over WebRTC; on the relay the host publishes once on a lane every guest reads and each guest has its own lane only the host reads.

## Controls, slide and magazine (added after the plan)

- **Crouch is Shift**, no longer Ctrl or C: Ctrl+W closes the tab, and a page cannot stop it except in full screen with the Keyboard Lock API, which only Chromium has and which a cross-origin iframe (Game Hub) may not get. So the game also goes full screen on click (a setting, on by default) and asks for the lock where it can, but the default binds no longer depend on it.
- **Slide on C**: tap while running (at least 4.6 m/s, on the ground, unscoped). It boosts to at least 8.6 m/s in a crouch, slows by 6.5 m/s² with 1.2 rad/s of steering, ends below 2.6 m/s or after 0.85 s, and has a 1.6 s cooldown. Jumping out keeps the speed. It is part of the shared movement code, so guests predict it like any other movement.
- **Magazine: 3 rounds** (was 5).

## More maps and rifle skins (added after the plan)

Asked for: more maps, each different from the others, and gun skins.

- **Four new maps**, each with its own look, layout and way of moving: **Frozen Harbour** (snow and ice, an icebreaker frozen in the bay, container stacks, a crane cab reached by a walkway), **Red Canyon** (three heights: canyon floor, ledges and mesas, joined by cliff trails, rope bridges and an arch over a pillar), **Moonlit Temple** (the first night map: a stepped pyramid, colonnades and ruins, lit by braziers) and **Rail Yard** (dusk; trains as moving-looking cover on five tracks, a footbridge over everything). They use the same kit and rules as the first three (mirror-symmetric halves, 160 × 120 m, at least 8 firing spots a side) and pass every map check and the bot walks (no falls).
- **New building pieces** in `kit.ts`: `stairBlock` (a solid building with a roof stair), `container`, `pine` and `peak` (backdrop mountains), and materials for snow, ice, stone, gravel, containers and glowing lamps. Everything is still drawn from code: nothing downloaded.
- **Night lighting** was tuned until a player at 50 m is visible through the scope but not obvious without it.
- **Bot route searches** now stop after working out 400 unbuilt spots, keeping what they built. A bot's first route across Rail Yard's unbuilt ground took 96 ms in one countdown tick; now no tick goes over about 13 ms.
- **Rifle skins** (`src/render/skins.ts`): 13 including the original. Each repaints the rifle's own texture with a pattern computed in the shader from the model's position (so it sticks to the rifle), keeping the texture's light and dark detail. Several glow. Metalness stays low because the scene has no reflection map, and metal there only darkens.
- **Skins are seen by everyone.** A guest sends its skin with its commands and the host sends every slot's skin in snapshots; bots get a spread of skins. The skin is a cosmetic choice, saved in the browser; it changes nothing about the rifle.

## Faster bullets (after the plan)

The plan's 300 m/s bullet took half a second to cross 150 m and felt sluggish ("slower than my grandma").

- **800 m/s**, close to a real rifle bullet. Bullet gravity rises from 9.81 to **50 m/s²** so drop still matters on these maps: 0.39 m at 100 m, 0.88 m at 150 m (the old bullet dropped 1.23 m at 150 m). Drop marks moved to 100, 150 and 200 m, and the scope labels only marks with room for them. Bullets expire after 1.2 s.
- **Hit test fix.** The simulation skipped players more than 6 m from the middle of a bullet's path for the tick. That was safe at 4.7 m a tick but not at 12.5 m: a player near either end of a tick's path could be skipped. The cut-off is now half the path's length plus 2.5 m, with a test at distances either side of whole ticks.
- **Bots: tracking lag.** With a short flight time the bots' deliberately imperfect lead (75% of the target's movement) hardly mattered, and they killed a player strafing between shots 12/12 at 40 m, 9/12 at 80 m and 5/12 at 120 m. They now aim where a moving player was 0.035 s + 1.6 ms per metre ago, as a person reacting to movement does. Measured again: a still player is killed in a median of 8–10 s at 40–120 m; a strafing player is killed 4/12, 0/12 and 1/12 (before the faster bullet: 6/12, 1/12, 0/12).

## Scopes, weather, hit direction, bolt feel (after the plan)

- **Staying scoped through the bolt.** The plan dropped the scope for the 1.3 s bolt cycle. To show the recoil and the bolt being worked inside the scope, as many shooters do, the scope now stays up through it (a reload still drops it). The kick and shake are visual only: the aim does not move, so the next shot goes where the reticle is. Follow-up shots can be taken without re-scoping; the bolt time is unchanged.
- **Scopes are per player and mostly cosmetic.** The simulation still only has scope levels 0–2; each scope sets the magnification of its levels. What matters to others is the glint: scopes under 4× never glint (Reflex 2×, Prism 3×), the 12× glints bigger. Each player's scope travels in the snapshots (and the guest's in its commands) so everyone draws the right glint, and bots notice glints by the same rule. Single-power scopes treat any level as that power.
- **Thermal** is drawn in two passes: the world with a flat grey material and a short fog of its own (so weather hardly hides anything), then only the players' render layer in white on top, using the first pass's depth so cover still hides them. Night vision is a CSS filter on the canvas while scoped.
- **Weather is simulated on the host.** Wind accelerates bullets sideways at 4 m/s² per m/s of wind (in the simulation, so it decides hits); guests copy wind and events from the snapshots, and their bullet trails drift the same way. Visibility events only change what can be seen: the scene's fog, the bots' sight (they see nothing past the visibility and notice things more slowly near it) and the glint. Events are rolled per round from a seed, with map-appropriate kinds; precipitation is drawn on the GPU in a box that follows the camera.
- **Bots and wind.** Bots aim off for 55–105% of the drift (picked per fight), so a strong wind makes them miss more, as it does people.
- **Hit direction** uses the shooter's position when the hit arrives (or the shot's origin), drawn as an arc around the middle of the screen.
- **Shell ejection** is synthesized like the other sounds: a scrape and flick as the bolt pulls the case, then three or four inharmonic brass pings as it bounces. You also hear other players' shells within 30 m.
