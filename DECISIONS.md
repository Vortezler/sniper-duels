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
- **Rotate** changes map every round in the order Skyscrapers, Jungle, Desert Town.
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
