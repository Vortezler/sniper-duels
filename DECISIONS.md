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
