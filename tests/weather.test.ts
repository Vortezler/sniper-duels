import { beforeAll, describe, expect, it } from 'vitest';
import { DT, RIFLE, ROUND, TICK_RATE } from '../src/shared/constants';
import type { Command, Settings } from '../src/shared/types';
import { holdAngle, stepBullet } from '../src/sim/ballistics';
import { initPhysics } from '../src/sim/physics';
import { WeatherSim } from '../src/sim/weather';
import { eyeOf, Sim } from '../src/sim/world';
import { calmWeather, visibility, WEATHER_TIMING, windPush } from '../src/shared/weather';
import { glintFactor, SCOPES, scopeAt, scopeIndex, scopeZoom } from '../src/shared/scopes';
import { decodeCommands, decodeSnapshot, encodeCommands, encodeSnapshot, type Snapshot } from '../src/net/protocol';

beforeAll(async () => { await initPhysics(); });

describe('weather events', () => {
  const roll = (enabled: boolean, overlap: boolean, seed: number) => {
    const w = new WeatherSim({ enabled, overlap });
    w.reset(seed, 1, 'range');
    let most = 0, any = false;
    for (let t = 0; t < 240 * TICK_RATE; t++) {
      w.step();
      const on = w.view.events.filter(e => e.strength > 0).length;
      most = Math.max(most, w.view.events.length);
      any ||= on > 0;
    }
    return { most, any };
  };

  it('never happen when the host turns weather off', () => {
    for (let seed = 1; seed <= 20; seed++) expect(roll(false, true, seed).any).toBe(false);
  });

  it('happen in most rounds, one at a time unless overlapping is allowed', () => {
    let rounds = 0, overlapped = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const single = roll(true, false, seed);
      expect(single.most).toBeLessThanOrEqual(1);
      if (single.any) rounds++;
      const both = roll(true, true, seed);
      expect(both.most).toBeLessThanOrEqual(WEATHER_TIMING.maxAtOnce);
      if (both.most > 1) overlapped++;
    }
    expect(rounds).toBeGreaterThan(20);
    expect(overlapped).toBeGreaterThan(5);
  });

  it('fade in and out, and fog cuts visibility', () => {
    const w = new WeatherSim({ enabled: false, overlap: false });
    w.reset(5, 1, 'range');
    w.start('fog', 30);
    w.step();
    expect(w.view.events[0].strength).toBeLessThan(0.05);
    for (let t = 0; t < 10 * TICK_RATE; t++) w.step();
    expect(w.view.events[0].strength).toBe(1);
    expect(visibility(w.view)).toBeCloseTo(55, 0);
    for (let t = 0; t < 25 * TICK_RATE; t++) w.step();
    expect(w.view.events.length).toBe(0);
    expect(visibility(w.view)).toBe(Infinity);
  });

  it('only rolls weather that suits the map', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const w = new WeatherSim({ enabled: true, overlap: true });
      w.reset(seed, 2, 'desert');
      for (let t = 0; t < 200 * TICK_RATE; t++) {
        w.step();
        for (const e of w.view.events) expect(['wind', 'sandstorm', 'fog']).toContain(e.kind);
      }
    }
  });
});

describe('wind', () => {
  it('pushes a bullet sideways by half a·t² (about 0.85 m at 150 m in a 12 m/s crosswind)', () => {
    const push = windPush({ events: [], wind: { x: 12, z: 0 } });
    let pos = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: -RIFLE.muzzleVelocity };
    while (pos.z > -150) ({ pos, vel } = stepBullet(pos, vel, DT, RIFLE.gravity, push));
    const t = 150 / RIFLE.muzzleVelocity;
    expect(pos.x).toBeCloseTo(0.5 * push.x * t * t, 1);
    expect(pos.x).toBeGreaterThan(0.75);
    expect(pos.x).toBeLessThan(0.95);
  });

  it('makes a chest shot that would hit miss, in the simulation', () => {
    const duel = (wind: boolean) => {
      const settings: Settings = { map: 'range', target: 5, bots: 0 };
      const sim = new Sim({ settings, names: ['A', 'B'], seed: 3 });
      for (let i = 0; i < ROUND.countdown * TICK_RATE + 2; i++) sim.step([null, null]);
      const place = (i: number, x: number) => {
        const p = sim.players[i];
        Object.assign(p, { x, y: 0, z: 40, vx: 0, vy: 0, vz: 0, ground: true });
        sim.physics.place(p.body, p);
      };
      place(0, -75);
      place(1, 75);
      if (wind) {
        // A steady crosswind: blowing along +z, across the line of fire.
        sim.weather.start('wind', 600, Math.PI / 2);
        for (let t = 0; t < 6 * TICK_RATE; t++) sim.step([null, null]);
        place(0, -75);
        place(1, 75);
      }
      sim.step([null, null]);
      const eye = eyeOf(sim.players[0]), q = sim.players[1];
      const dx = q.x - eye.x, dz = q.z - eye.z, dy = q.y + 1.15 - eye.y, flat = Math.hypot(dx, dz);
      const aim = { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, flat) + holdAngle(flat) };
      const c: Command = { seq: 0, moveX: 0, moveZ: 0, ...aim, jump: false, crouch: false, zoom: 2, fire: { id: 1, ...aim } };
      sim.step([c, null]);
      const drift = Math.hypot(sim.weatherView.wind.x, sim.weatherView.wind.z);
      for (let t = 0; t < TICK_RATE; t++) sim.step([null, null]);
      return { hp: sim.players[1].hp, drift };
    };
    expect(duel(false).hp).toBe(50);
    const windy = duel(true);
    expect(windy.drift).toBeGreaterThan(6);
    expect(windy.hp).toBe(100);
  });
});

describe('scopes', () => {
  it('low-power scopes give off no glint; the 12× glints most', () => {
    expect(glintFactor(scopeAt(scopeIndex('standard')), 1)).toBe(1);
    expect(glintFactor(scopeAt(scopeIndex('standard')), 0)).toBe(0);
    expect(glintFactor(scopeAt(scopeIndex('reflex')), 1)).toBe(0);
    expect(glintFactor(scopeAt(scopeIndex('prism')), 1)).toBe(0);
    expect(glintFactor(scopeAt(scopeIndex('hunter')), 2)).toBeGreaterThan(1);
    expect(scopeZoom(scopeAt(scopeIndex('hunter')), 2)).toBe(12);
    // A single-power scope at "level 2" (a bot or an old packet) stays at its one power.
    expect(scopeZoom(scopeAt(scopeIndex('thermal')), 2)).toBe(4);
    expect(new Set(SCOPES.map(s => s.id)).size).toBe(SCOPES.length);
  });
});

describe('wire format', () => {
  it('carries weather and scopes in snapshots, and the scope in commands', () => {
    const snap: Snapshot = {
      t: 'snap', matchId: 1, seed: 2, tick: 3, keys: ['', 'g'], acks: [[-1, 0], [4, 0]], hostTime: 9, names: ['A', 'B'],
      skins: [0, 3], scopes: [2, 5],
      weather: { wind: { x: 3.25, z: -8.5 }, events: [{ kind: 'blizzard', strength: 0.5 }, { kind: 'wind', strength: 1 }] },
      round: { phase: 'live', number: 1, left: 60, map: 'harbour', score: [0, 0], target: 5, choice: 'harbour', winner: -1, result: '', limit: 120 },
      players: null, events: [],
    };
    const back = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(snap))))!;
    expect(back.scopes).toEqual([2, 5]);
    expect(back.weather).toEqual(snap.weather);
    const calm = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot({ ...snap, weather: calmWeather() }))))!;
    expect(calm.weather).toEqual(calmWeather());
    // Junk weather is ignored, not trusted.
    const bad = { ...encodeSnapshot(snap), w: [1, 2, 99, 0.5] };
    expect(decodeSnapshot(bad)!.weather).toBeUndefined();
    const cmds = decodeCommands(JSON.parse(JSON.stringify(encodeCommands({ t: 'cmd', cmds: [], fires: [], ack: 0, echo: 0, hold: 0, scope: 4 }))))!;
    expect(cmds.scope).toBe(4);
  });
});
