import { beforeAll, describe, expect, it } from 'vitest';
import type { Command } from '../src/shared/types';
import { initPhysics } from '../src/sim/physics';
import { Sim } from '../src/sim/world';
import { Bot } from '../src/sim/bot';
import { NavGraph } from '../src/sim/nav';

let seq = 0;
const idle = (yaw = Math.PI / 2, crouch = false): Command => ({ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch: 0, jump: false, crouch, zoom: 0 });

function toLive(sim: Sim, bot: Bot) {
  while (sim.match.phase !== 'live') sim.step([idle(), bot.command()]);
}

function place(sim: Sim, i: number, x: number, z: number, yaw: number) {
  const p = sim.players[i];
  Object.assign(p, { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw });
  sim.physics.place(p.body, p);
}

beforeAll(() => initPhysics());

describe('bot', () => {
  it('beats a player standing in the open, but not instantly', () => {
    const times: number[] = [];
    for (let run = 0; run < 4; run++) {
      const sim = new Sim({ settings: { map: 'range', target: 10, bots: 0 }, names: ['You', 'Bot'] });
      const bot = new Bot(sim);
      toLive(sim, bot);
      place(sim, 0, -40, -40, Math.PI / 2);
      place(sim, 1, 40, -40, -Math.PI / 2 + 0.3);
      (bot as unknown as { yaw: number }).yaw = -Math.PI / 2 + 0.3;
      const start = sim.time;
      for (let t = 0; t < 64 * 30 && sim.players[0].alive; t++) sim.step([idle(), bot.command()]);
      times.push(sim.players[0].alive ? Infinity : sim.time - start);
      sim.free();
    }
    for (const t of times) {
      expect(t).toBeGreaterThan(1.5);
      expect(t).toBeLessThan(30);
    }
  }, 60_000);

  it('walks to firing spots (or finds the player) on every map without falling off', () => {
    for (const map of ['skyscrapers', 'jungle', 'desert'] as const) {
      const sim = new Sim({ settings: { map, target: 10, bots: 0 }, names: ['You', 'Bot'] });
      const bot = new Bot(sim);
      toLive(sim, bot);
      let held = false;
      for (let t = 0; t < 64 * 40 && sim.match.phase === 'live'; t++) {
        // The player crouches out of the way at their spawn.
        sim.step([idle(sim.players[0].yaw, true), bot.command()]);
        held ||= (bot as unknown as { state: string }).state === 'hold';
      }
      // Either it settled at a spot or it found and shot the player on the way.
      const killed = !sim.players[0].alive && sim.match.outcome?.cause !== 'fall';
      expect(held || killed, map).toBe(true);
      expect(sim.match.outcome?.cause === 'fall' && sim.match.outcome.victim === 1, map).toBe(false);
      sim.free();
    }
  }, 60_000);

  it('does not treat a ledge beside a ramp as walkable', async () => {
    const sim = new Sim({ settings: { map: 'desert', target: 10, bots: 0 }, names: ['You', 'Bot'] });
    const nav = new NavGraph(sim.physics, sim.map);
    // Top of the stair ramp of the east house (y 2.47) and the roof beside it (y 3.45).
    const top = nav.nearest({ x: 22, y: 2.47, z: 38 })!;
    const roof = nav.nearest({ x: 23, y: 3.45, z: 37 })!;
    expect(top.y).toBeCloseTo(2.47, 1);
    expect(roof.y).toBeCloseTo(3.45, 1);
    expect(nav.neighbours(top.id).some(l => l.to === roof.id && !l.jump)).toBe(false);
    expect(nav.route(top, roof)).not.toBeNull();
    sim.free();
  });
});
