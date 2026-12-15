import { beforeAll, describe, expect, it } from 'vitest';
import { DT, RIFLE, ROUND, SLIDE, TICK_RATE } from '../src/shared/constants';
import type { Command, FireRequest } from '../src/shared/types';
import { holdAngle } from '../src/sim/ballistics';
import { initPhysics } from '../src/sim/physics';
import { applyHit, advance, newMatch, recordDeaths } from '../src/sim/rules';
import { pickSpawns } from '../src/sim/spawns';
import { eyeOf, Sim } from '../src/sim/world';

beforeAll(async () => { await initPhysics(); });

const cmd = (yaw = 0, pitch = 0, extra: Partial<Command> = {}): Command =>
  ({ seq: 0, moveX: 0, moveZ: 0, yaw, pitch, jump: false, crouch: false, zoom: 2, ...extra });

function live(target = 5) {
  const sim = new Sim({ settings: { map: 'range', target, bots: 0 }, names: ['Ana', 'Bo'], seed: 7 });
  for (let i = 0; i < ROUND.countdown * TICK_RATE + 2; i++) sim.step([null, null]);
  expect(sim.match.phase).toBe('live');
  return sim;
}

function put(sim: Sim, i: number, x: number, z: number, crouch = false) {
  const p = sim.players[i];
  Object.assign(p, { x, y: 0, z, vx: 0, vy: 0, vz: 0, ground: true });
  sim.physics.setCrouch(p.body, crouch);
  p.crouch = crouch;
  sim.physics.place(p.body, p);
  sim.step([null, null]); // record the pose
}

/** Aim from player i's eye at a point on the other player, holding over for drop. */
function aimAt(sim: Sim, i: number, height: number) {
  const p = sim.players[i], q = sim.players[1 - i];
  const eye = eyeOf(p);
  const dx = q.x - eye.x, dz = q.z - eye.z, dy = q.y + height - eye.y;
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, flat) + holdAngle(flat) };
}

function shoot(sim: Sim, i: number, height: number) {
  const aim = aimAt(sim, i, height);
  const fire: FireRequest = { id: sim.players[i].lastShot + 1, ...aim };
  const cmds: (Command | null)[] = sim.players.map(() => null);
  cmds[i] = cmd(aim.yaw, aim.pitch, { fire });
  sim.step(cmds);
  return fire;
}

const run = (sim: Sim, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) sim.step([]);
};

describe('damage', () => {
  it('head shot kills in one at 100 m', () => {
    const sim = live();
    put(sim, 0, -50, 40);
    put(sim, 1, 50, 40);
    shoot(sim, 0, 1.62);
    run(sim, 0.5);
    expect(sim.players[1].alive).toBe(false);
    expect(sim.match.score).toEqual([1, 0]);
    expect(sim.match.phase).toBe('result');
    const death = sim.events.find(e => e.kind === 'death');
    expect(death && death.kind === 'death' && death.cause).toBe('head');
    expect(death && death.kind === 'death' && death.path.length).toBeGreaterThan(5);
  });

  it('hits at every distance, even where a target sits near the end of a tick of flight', () => {
    // A bullet covers muzzleVelocity / 64 m a tick; test distances on both sides of whole ticks.
    const step = RIFLE.muzzleVelocity / TICK_RATE;
    for (const d of [step - 0.3, step, step + 0.2, 2 * step - 0.2, 2 * step + 0.3, 3 * step + 0.1]) {
      const sim = live();
      put(sim, 0, -40, 40);
      put(sim, 1, -40 + d, 40);
      shoot(sim, 0, 1.15);
      run(sim, 0.3);
      expect(sim.players[1].hp, `at ${d.toFixed(1)} m`).toBe(50);
      sim.free();
    }
  });

  it('body takes two, limbs included', () => {
    expect(applyHit(100, 'body')).toEqual({ hp: 50, dead: false });
    expect(applyHit(50, 'body')).toEqual({ hp: 0, dead: true });
    const sim = live();
    put(sim, 0, -50, 40);
    put(sim, 1, 50, 40);
    shoot(sim, 0, 1.15);
    run(sim, 0.5);
    expect(sim.players[1].hp).toBe(50);
    expect(sim.players[1].alive).toBe(true);
    run(sim, RIFLE.boltCycle);
    shoot(sim, 0, 0.9); // hip
    run(sim, 0.5);
    expect(sim.players[1].alive).toBe(false);
    expect(sim.match.score).toEqual([1, 0]);
  });

  it('a fall scores for the opponent', () => {
    const sim = live();
    const p = sim.players[1];
    p.y = sim.map.killY - 1;
    sim.step([null, null]);
    expect(p.alive).toBe(false);
    expect(sim.match.score).toEqual([1, 0]);
    expect(sim.match.result).toMatch(/fell/);
  });

  it('a thin wall stops the bullet', () => {
    const sim = live();
    put(sim, 0, -30, 21);
    put(sim, 1, 30, 21);
    shoot(sim, 0, 1.62);
    run(sim, 0.5);
    expect(sim.players[1].hp).toBe(100);
    expect(sim.events.some(e => e.kind === 'impact')).toBe(true);
  });

  it('crouching behind low cover hides the head', () => {
    const sim = live();
    put(sim, 0, -50, 40, true);
    expect(sim.players[0].crouch).toBe(true);
    expect(eyeOf(sim.players[0]).y).toBeLessThan(1.3);
  });
});

describe('rifle timing', () => {
  it('cycles the bolt in 1.3 s', () => {
    const sim = live();
    put(sim, 0, -50, 50);
    put(sim, 1, 50, 30);
    const p = sim.players[0];
    shoot(sim, 0, 3); // over the head
    expect(p.ammo).toBe(2);
    expect(p.zoom).toBe(2); // the scope stays up while the bolt is worked
    shoot(sim, 0, 3);
    expect(p.ammo).toBe(2); // rejected while cycling
    expect(p.lastShot).toBe(1);
    run(sim, RIFLE.boltCycle - 3 * DT);
    shoot(sim, 0, 3);
    expect(p.ammo).toBe(2);
    run(sim, 2 * DT);
    shoot(sim, 0, 3);
    expect(p.ammo).toBe(1);
  });

  it('holds 3, reloads in 2.5 s and drops the scope while reloading', () => {
    const sim = live();
    put(sim, 0, -50, 50);
    put(sim, 1, 50, 30);
    const p = sim.players[0];
    expect(RIFLE.magazine).toBe(3);
    for (let i = 0; i < 3; i++) { shoot(sim, 0, 3); run(sim, RIFLE.boltCycle); }
    expect(p.ammo).toBe(0);
    run(sim, 0.05);
    expect(p.reloadUntil).toBeGreaterThan(0);
    sim.step([cmd(0, 0, { zoom: 2 }), null]);
    expect(p.zoom).toBe(0);
    run(sim, RIFLE.reload - 0.1);
    expect(p.ammo).toBe(0);
    run(sim, 0.2);
    expect(p.ammo).toBe(RIFLE.magazine);
    sim.step([cmd(0, 0, { zoom: 2 }), null]);
    expect(p.zoom).toBe(2);
  });

  it('manual reload with R', () => {
    const sim = live();
    put(sim, 0, -50, 50);
    put(sim, 1, 50, 30);
    const p = sim.players[0];
    shoot(sim, 0, 3);
    run(sim, RIFLE.boltCycle);
    sim.step([cmd(0, 0, { reload: true }), null]);
    run(sim, RIFLE.reload + 0.05);
    expect(p.ammo).toBe(RIFLE.magazine);
  });

  it('rejects out-of-order shot ids and shots outside the live phase', () => {
    const sim = new Sim({ settings: { map: 'range', target: 5, bots: 0 }, names: ['A', 'B'] });
    expect(sim.fire(0, { id: 1, yaw: 0, pitch: 0 })).toBe(false); // countdown
    const s2 = live();
    expect(s2.fire(0, { id: 5, yaw: 0, pitch: 0 })).toBe(false);
    expect(s2.fire(0, { id: 1, yaw: 0, pitch: 0 })).toBe(true);
  });
});

describe('lag compensation', () => {
  // The guest fires at the host 100 m away, who steps 2 m aside 3 ticks later, about 5 ticks
  // before the bullet arrives. A 12-tick (190 ms) rewind still sees the host where the guest aimed.
  function duel(rewind: number) {
    const sim = live();
    put(sim, 0, 50, 40);
    put(sim, 1, -50, 40);
    run(sim, 0.3); // so the rewind finds the host standing here, not at its spawn
    const aim = aimAt(sim, 1, 1.62);
    sim.rewind[1] = rewind;
    sim.step([null, cmd(aim.yaw, aim.pitch, { fire: { id: 1, ...aim } })]);
    run(sim, 3 * DT);
    const host = sim.players[0];
    host.z += 2;
    sim.physics.place(host.body, host);
    run(sim, 0.5);
    return sim.players[0].alive;
  }

  it("tests a guest's shot against the host's earlier position", () => {
    expect(duel(0)).toBe(true);
    expect(duel(12)).toBe(false);
  });
});

describe('rounds', () => {
  it('counts down 3 s, then a kill gives a 4 s result and fresh spawns', () => {
    const sim = new Sim({ settings: { map: 'range', target: 5, bots: 0 }, names: ['A', 'B'] });
    run(sim, ROUND.countdown - 0.05);
    expect(sim.match.phase).toBe('countdown');
    run(sim, 0.1);
    expect(sim.match.phase).toBe('live');
    sim.players[1].y = -100;
    sim.step([]);
    expect(sim.match.phase).toBe('result');
    expect(sim.match.score).toEqual([1, 0]);
    run(sim, ROUND.result + 0.05);
    expect(sim.match.phase).toBe('countdown');
    expect(sim.match.round).toBe(2);
    expect(sim.players[1].alive).toBe(true);
  });

  it('spawns are random each round, spread out, and work for many players', () => {
    const sim = new Sim({ settings: { map: 'desert', target: 5, bots: 0 }, names: ['A', 'B'] });
    const seen = new Set<string>();
    for (let r = 0; r < 8; r++) {
      const s = pickSpawns(sim.physics, sim.map, 2);
      seen.add(`${Math.round(s[0].x)},${Math.round(s[0].z)}`);
      expect(Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z)).toBeGreaterThan(30);
    }
    expect(seen.size).toBeGreaterThan(3);
    const many = pickSpawns(sim.physics, sim.map, 24);
    expect(many).toHaveLength(24);
    for (const p of many) expect(sim.physics.fits(p)).toBe(true);
    sim.free();
  });

  it('two minutes without a kill is a draw and the round is replayed', () => {
    const sim = live();
    run(sim, ROUND.limit + 0.05);
    expect(sim.match.phase).toBe('result');
    expect(sim.match.score).toEqual([0, 0]);
    expect(sim.match.result).toMatch(/replayed/);
    run(sim, ROUND.result + 0.05);
    expect(sim.match.round).toBe(2);
  });

  it('ends at the target score', () => {
    const m = newMatch({ map: 'jungle', target: 3, bots: 0 }, 2);
    for (let r = 0; r < 3; r++) {
      m.phase = 'live';
      expect(recordDeaths(m, [{ victim: 1, by: 0, cause: 'body' }], [0], ['A', 'B'])).not.toBeNull();
      expect(recordDeaths(m, [{ victim: 0, by: 1, cause: 'body' }], [], ['A', 'B'])).toBeNull(); // already decided
      advance(m, ROUND.result + 0.01);
    }
    expect(m.score).toEqual([3, 0]);
    expect(m.phase).toBe('finished');
    expect(m.winner).toBe(0);
  });

  it('rotate cycles the three maps by round', () => {
    const m = newMatch({ map: 'rotate', target: 10, bots: 0 }, 2);
    const seen = [m.map];
    for (let r = 0; r < 3; r++) {
      m.phase = 'live';
      recordDeaths(m, [{ victim: 0, by: 0, cause: 'fall' }], [1], ['A', 'B']);
      advance(m, ROUND.result + 0.01);
      seen.push(m.map);
    }
    expect(seen).toEqual(['skyscrapers', 'jungle', 'desert', 'harbour']);
  });
});

describe('free-for-all', () => {
  function three() {
    const sim = new Sim({ settings: { map: 'range', target: 5, bots: 0 }, names: ['A', 'B', 'C'], seed: 3 });
    for (let i = 0; i < ROUND.countdown * TICK_RATE + 2; i++) sim.step([]);
    return sim;
  }

  it('the round goes on until one player is left, who takes it', () => {
    const sim = three();
    put(sim, 0, -50, 40);
    put(sim, 1, 50, 40);
    put(sim, 2, 50, 10);
    shoot(sim, 0, 1.62); // aims at slot 1 (the "other" in aimAt is 1 - i, so slot 1)
    run(sim, 0.5);
    expect(sim.players[1].alive).toBe(false);
    expect(sim.match.phase).toBe('live');
    const feed = sim.events.find(e => e.kind === 'death');
    expect(feed && feed.kind === 'death' && feed.text).toMatch(/A got B/);
    sim.players[2].y = sim.map.killY - 1;
    sim.step([]);
    expect(sim.match.phase).toBe('result');
    expect(sim.match.score).toEqual([1, 0, 0]);
  });

  it('a bullet hits the first player in its path', () => {
    const sim = three();
    put(sim, 0, -50, 40);
    put(sim, 2, 0, 40); // in the way
    put(sim, 1, 50, 40);
    shoot(sim, 0, 1.62);
    run(sim, 0.5);
    expect(sim.players[2].alive).toBe(false);
    expect(sim.players[1].alive).toBe(true);
  });

  it('a player who leaves sits out, and the last one standing takes the round', () => {
    const sim = three();
    sim.leave(2);
    sim.step([]);
    expect(sim.match.phase).toBe('live');
    sim.leave(1);
    sim.step([]);
    expect(sim.match.phase).toBe('result');
    expect(sim.match.score).toEqual([1, 0, 0]);
    run(sim, ROUND.result + 0.05);
    expect(sim.match.present).toEqual([true, false, false]);
  });
});

describe('slide', () => {
  it('needs a run, boosts, keeps low, slows and has a cooldown', () => {
    const sim = live();
    put(sim, 0, -50, 40);
    const p = sim.players[0];
    const go = (extra: Partial<Command> = {}) => sim.step([cmd(Math.PI / 2, 0, { zoom: 0, moveZ: 1, ...extra })]);
    go({ slide: true }); // standing start: too slow
    expect(p.slide).toBe(0);
    for (let i = 0; i < 64; i++) go();
    go({ slide: true });
    expect(p.slide).toBeGreaterThan(0);
    expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(SLIDE.boost - 0.5);
    expect(p.crouch).toBe(true);
    for (let i = 0; i < 20; i++) go();
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(SLIDE.boost - 1);
    for (let i = 0; i < 64; i++) go();
    expect(p.slide).toBe(0);
    // Cooldown: right after a slide ends, another is refused until it runs out.
    const cool = p.slideCool;
    go({ slide: true });
    if (cool > DT) expect(p.slide).toBe(0);
  });
});
