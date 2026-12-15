// Measures the bot: how long it takes to kill a target standing in the open, strafing, or
// crouched, at several ranges on the test range, and how it does walking the real maps.
//   npx tsx scripts/bot-duel.ts
import { MAP_ROTATION, type Command, type MapChoice } from '../src/shared/types';
import { initPhysics } from '../src/sim/physics';
import { Sim } from '../src/sim/world';
import { Bot } from '../src/sim/bot';

await initPhysics();

function place(sim: Sim, i: number, x: number, y: number, z: number, yaw = 0) {
  const p = sim.players[i];
  Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0, yaw });
  sim.physics.place(p.body, p);
}

function live(sim: Sim, bot: Bot, human: () => Command) {
  for (let i = 0; i < 64 * 5 && sim.match.phase !== 'live'; i++) sim.step([human(), bot.command()]);
}

let seq = 0;
const still = (yaw = Math.PI / 2, crouch = false): Command => ({ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch: 0, jump: false, crouch, zoom: 0 });

function trial(range: number, mode: 'still' | 'strafe' | 'crouch') {
  const sim = new Sim({ settings: { map: 'range' as MapChoice, target: 10, bots: 0 }, names: ['Human', 'Bot'] });
  const bot = new Bot(sim);
  live(sim, bot, () => still());
  // Human on the left, bot facing roughly at them from `range` metres.
  place(sim, 0, -range / 2, 0, -40, Math.PI / 2);
  place(sim, 1, range / 2, 0, -40, -Math.PI / 2 + 0.3);
  // Facing roughly towards the player (0.3 rad off), as if it had been watching that way.
  (bot as unknown as { yaw: number }).yaw = -Math.PI / 2 + 0.3;
  const start = sim.time;
  let firstShot = -1, shots = 0;
  const seen = new Set<number>();
  for (let t = 0; t < 64 * 25; t++) {
    const k = Math.floor(sim.time / 1.1) % 2 ? 1 : -1;
    const cmd = mode === 'strafe' ? { ...still(), moveZ: 0, moveX: k } : still(Math.PI / 2, mode === 'crouch');
    sim.step([cmd, bot.command()]);
    for (const e of sim.events) if (e.kind === 'shot' && e.by === 1 && !seen.has(e.id)) {
      seen.add(e.id);
      shots++;
      if (firstShot < 0) firstShot = sim.time - start;
    }
    if (!sim.players[0].alive || sim.match.phase !== 'live') break;
  }
  sim.free();
  return { kill: !sim.players[0].alive ? sim.time - start : null, firstShot, shots };
}

// `npx tsx scripts/bot-duel.ts --maps` skips the range trials, `--trials` the map walks; add map names to pick maps.
const argv = (globalThis as unknown as { process: { argv: string[] } }).process.argv.slice(2);
const mapsOnly = argv.includes('--maps');
const pick = MAP_ROTATION.filter(m => argv.includes(m));
for (const mode of mapsOnly ? [] : ['still', 'strafe', 'crouch'] as const) {
  for (const range of [40, 80, 120]) {
    const runs = Array.from({ length: 12 }, () => trial(range, mode));
    const kills = runs.filter(r => r.kill !== null).map(r => r.kill!) .sort((a, b) => a - b);
    const shots = runs.reduce((s, r) => s + r.shots, 0);
    const first = runs.filter(r => r.firstShot >= 0).map(r => r.firstShot).sort((a, b) => a - b);
    console.log(`${mode.padEnd(6)} ${String(range).padStart(3)} m: killed ${kills.length}/12 in median ${kills.length ? kills[kills.length >> 1].toFixed(1) : '-'} s, `
      + `first shot median ${first.length ? first[first.length >> 1].toFixed(1) : '-'} s, ${shots} shots`);
  }
}

// Walking the real maps: the bot alone for 90 s of a round, six times per map; does it move,
// reach spots and stay on the map? The human crouches at their spawn.
for (const map of argv.includes('--trials') ? [] : pick.length ? pick : MAP_ROTATION) {
  let falls = 0, spots = 0, walked = 0, found = 0, worst = 0;
  for (let run = 0; run < 6; run++) {
    const sim = new Sim({ settings: { map, target: 10, bots: 0 }, names: ['Human', 'Bot'] });
    const bot = new Bot(sim);
    live(sim, bot, () => still());
    let last = { x: sim.players[1].x, z: sim.players[1].z }, prev = '';
    for (let t = 0; t < 64 * 90 && sim.match.phase === 'live'; t++) {
      const t0 = performance.now();
      sim.step([still(sim.players[0].yaw, true), bot.command()]);
      worst = Math.max(worst, performance.now() - t0);
      const p = sim.players[1];
      walked += Math.hypot(p.x - last.x, p.z - last.z);
      last = { x: p.x, z: p.z };
      const st = (bot as unknown as { state: string }).state;
      if (st === 'hold' && prev !== 'hold') spots++;
      prev = st;
    }
    const o = sim.match.outcome;
    if (o?.cause === 'fall' && o.victim === 1) falls++;
    if (o && o.victim === 0) found++;
    sim.free();
  }
  console.log(`${map.padEnd(11)}: falls ${falls}/6, spots reached ${(spots / 6).toFixed(1)} per run, walked ${(walked / 6).toFixed(0)} m per run, found and killed the hiding human in ${found}/6, slowest tick ${worst.toFixed(1)} ms`);
}
