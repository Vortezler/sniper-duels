# Add Sniper Duels (draft pull request for Kumori1313/game-hub)

Branch: `add-sniper-duels`, on top of `main` (31501d2).

## What this adds

Sniper Duels, a first-person sniper free-for-all by Vortezler (seven maps, rifle skins, computer players), as a room game for 2–4 people that opens in an iframe, following the Counter-Attack Web integration. The host can add up to 28 bots inside the game; the hub only seats the people.

- **Migration** `20261213233000_sniper_duels_rooms.sql`: catalog row `sniper-duels` (2–4 players, contract version 2, launch path `/sniper-duels/`, `playable=false`), room adapter (host-only start with at least two connected players; the host leaving closes the room, a guest leaving a running match gives up only their seat unless fewer than two would remain), `sniper-duels` branch in `dispatch_room_game` (every existing branch kept), signaling table (one row per sender and recipient) and `sniper_duels_signal` RPC with role checks, Realtime policies for `sniper-duels:<lobby>:<round>:host` (host publishes, members read) and `:peer:<user>` (that guest publishes, the host reads).
- **Lobby page** `src/sniper-duels-room.js` and relay bridge `src/sniper-duels-relay.js` (host forwards only snapshots, guests only commands; 3-message burst, about 14 a second, 16,000-character cap), route `?game=sniper-duels`, catalog card (provider Vortezler, 2–4 players). The game gets opaque member keys (a hash of lobby and user), never user ids, and the frame may go full screen.
- **Flag** `VITE_ENABLE_SNIPER_DUELS` in the code, `vite.config.js` (`frame-src` gets `https://vortezler.github.io/sniper-duels/`, or `http://127.0.0.1:5179/sniper-duels/` locally) and the Pages workflow.
- **Tests**: `npm run test:sniper-duels` (three players: ships disabled, 2–4 seats, admission, host-only start, per-recipient role-bound signaling, members-only relay with private guest lanes, a guest leaving a running match, revoked on close) and `tests/browser/sniper-duels.spec.js` (direct and relay, guest frame reload, host leave).
- **Docs**: `docs/sniper-duels.md`, README section.

Realtime budget: on the relay, the host sends about 13 messages a second once for all guests and each guest about 13 (about 52 counted messages a second for four people).

## Testing

- `npm test` passes and the hub builds with the flag on.
- Not run: the migration and the Supabase-backed tests (no Docker on the machine this was built on). Please run `npm run test:sniper-duels` and `TEST_SNIPER_DUELS=true npm run test:e2e -- tests/browser/sniper-duels.spec.js` against local Supabase before merging.
- The game side was tested with two-tab matches at 150 ms round trip and 5% loss, on direct and relay rates, and through a stand-in hub page that does this branch's handshake, signaling and relay: direct matches with four people and relay matches with three, guests leaving mid-match, and guest reloads that rejoin.

## Merging with Prop Hunt

`add-prop-hunt` also redefines `dispatch_room_game` and edits the catalog, `main.js` and `vite.config.js`. Whichever lands second needs the other's branch added to its `dispatch_room_game` and its entries kept in those files.

## Enabling

After the migration, enable it with a migration that sets `playable=true` for `sniper-duels`, and set the `VITE_ENABLE_SNIPER_DUELS` Actions variable to `true`.

## Screenshots

![Skyscrapers](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/1-skyscrapers.png)
![Jungle](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/2-jungle.png)
![Desert Town](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/3-desert-town.png)
![Frozen Harbour](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/5-frozen-harbour.png)
![Red Canyon](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/6-red-canyon.png)
![Moonlit Temple](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/7-moonlit-temple.png)
![Rail Yard](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/8-rail-yard.png)
![Scope](https://raw.githubusercontent.com/Vortezler/sniper-duels/main/docs/screenshots/4-scope.png)

## Licenses

Sniper Duels is MIT. It bundles three (MIT) and Rapier (Apache-2.0), reuses parts of Counter-Attack Web (MIT) and the Polyy rifle model (CC0); see THIRD_PARTY.md in the game repository. The hub changes add no dependencies.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
