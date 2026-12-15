// Multiplayer tests in pages of one browser, connected by the local dev transport
// (`?dev=local`). They use the dev-only `window.__sniper` hooks to place players and aim.
import { expect, test, type Page } from '@playwright/test';

type Hooks = {
  debugState(): { slot: number; names: string[]; round: { phase: string; score: number[]; map: string; result: string } | null; rtt: number; relayed: boolean };
  debugShootAt(part: 'head' | 'body', who?: number): boolean;
  debugTeleport(i: number, x: number, y: number, z: number): void;
};
const state = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as { __sniper: Hooks }).__sniper.debugState();
  return { slot: s.slot, names: s.names, phase: s.round?.phase, score: s.round?.score, map: s.round?.map, result: s.round?.result, rtt: s.rtt, relayed: s.relayed };
});
const shoot = (page: Page, part: 'head' | 'body', who = -1) =>
  page.evaluate(([p, w]) => (window as unknown as { __sniper: Hooks }).__sniper.debugShootAt(p as 'head' | 'body', w as number), [part, who]);
const place = (page: Page, i: number, x: number, y: number, z: number) =>
  page.evaluate(([i, x, y, z]) => (window as unknown as { __sniper: Hooks }).__sniper.debugTeleport(i, x, y, z), [i, x, y, z]);
/** Stops the host's bots so they stay where they are put. */
const stopBots = (page: Page) => page.evaluate(() => { (window as unknown as { __sniper: { bots: unknown[] } }).__sniper.bots = []; });

async function open(page: Page, query: string) {
  await page.goto('?dev=local&' + query);
  await page.waitForFunction(() => '__sniper' in window);
}

async function live(page: Page) {
  await expect.poll(async () => (await state(page)).phase, { timeout: 20000 }).toBe('live');
}

async function start(host: Page, map: RegExp, target: string, bots = 0) {
  await host.getByRole('radio', { name: map }).check();
  await host.getByRole('radio', { name: target, exact: true }).check();
  for (let i = 0; i < bots; i++) await host.getByRole('button', { name: 'More bots' }).click();
  await host.getByRole('button', { name: 'Start match' }).click();
}

for (const net of ['', 'lag=75&loss=0.05&relay=1']) {
  test(`a round over the local transport${net ? ' with lag, loss and relay rates' : ''}`, async ({ browser }) => {
    const context = await browser.newContext();
    const room = 'room=' + Math.random().toString(36).slice(2, 10);
    const host = await context.newPage();
    const guest = await context.newPage();
    await open(host, `host=1&name=Ana&${room}&${net}`);
    await open(guest, `name=Bo&${room}&${net}`);
    await expect(guest.getByText('Waiting for Ana to choose the map, score and bots…')).toBeVisible({ timeout: 15000 });

    await start(host, /Test Range/, '3');
    await live(host);
    await live(guest);
    if (net) expect((await state(guest)).relayed).toBe(true);

    // Guest kills the host with a head shot at 50 m (lag compensated on the host).
    await place(host, 0, -20, 0, -40);
    await place(host, 1, 30, 0, -40);
    await guest.waitForTimeout(1200);
    expect(await shoot(guest, 'head')).toBe(true);
    await expect.poll(async () => (await state(host)).score, { timeout: 8000 }).toEqual([0, 1]);
    expect((await state(guest)).result).toMatch(/Bo wins the round/);

    // Next round: the host needs two body shots.
    await live(host);
    await place(host, 0, -20, 0, -40);
    await place(host, 1, 30, 0, -40);
    await host.waitForTimeout(800);
    await shoot(host, 'body');
    await host.waitForTimeout(1700);
    await shoot(host, 'body');
    await expect.poll(async () => (await state(guest)).score, { timeout: 8000 }).toEqual([1, 1]);
    if (net) expect((await state(host)).rtt).toBeGreaterThan(0.12);
    await context.close();
  });
}

test('three people and two bots: every guest gets a slot, guests can shoot each other, a guest can leave', async ({ browser }) => {
  const context = await browser.newContext();
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const [host, bo, cy] = await Promise.all([context.newPage(), context.newPage(), context.newPage()]);
  await open(host, `host=1&name=Ana&${room}`);
  await open(bo, `name=Bo&${room}`);
  await open(cy, `name=Cy&${room}`);
  await expect(host.getByText('Players: Ana, Bo, Cy')).toBeVisible({ timeout: 15000 });
  await start(host, /Test Range/, '3', 2);
  for (const page of [host, bo, cy]) await live(page);
  expect((await state(bo)).slot).toBe(1);
  expect((await state(cy)).slot).toBe(2);
  expect((await state(cy)).names).toEqual(['Ana', 'Bo', 'Cy', 'Bot 1', 'Bot 2']);

  await stopBots(host);
  await place(host, 0, -60, 0, -40);
  await place(host, 1, -30, 0, 40);
  await place(host, 2, 30, 0, 40);
  await place(host, 3, 60, 0, -40);
  await place(host, 4, 65, 0, 0);
  await bo.waitForTimeout(1200);
  expect(await shoot(bo, 'head', 2)).toBe(true);
  await expect.poll(() => host.evaluate(() => (window as unknown as { __sniper: { sim: { alive(): number[] } } }).__sniper.sim.alive()), { timeout: 8000 })
    .toEqual([0, 1, 3, 4]);

  await bo.evaluate(() => (window as unknown as { __sniper: { leave(): void } }).__sniper.leave());
  await expect.poll(() => host.evaluate(() => (window as unknown as { __sniper: { sim: { alive(): number[] } } }).__sniper.sim.alive()), { timeout: 8000 })
    .toEqual([0, 3, 4]);
  expect((await state(host)).phase).toBe('live');
  await context.close();
});

test('every map loads and starts a round', async ({ browser }) => {
  test.setTimeout(300000);
  const context = await browser.newContext();
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  await open(host, `host=1&name=Ana&${room}`);
  await open(guest, `name=Bo&${room}`);
  await expect(guest.getByText(/Waiting for Ana/)).toBeVisible({ timeout: 15000 });
  await start(host, /Rotate/, '10');
  // Per map: where the host stands, and the guest about 25–35 m away in clear view.
  const spots: Record<string, number[]> = {
    skyscrapers: [-5, 40, -5, 5.5, 40, -5],
    jungle: [-60, 0, -49, -25, 0, -49],
    desert: [-50, 0, 0, -20, 0, 0],
    harbour: [-30, 0, -30, -30, 0, -55],
    canyon: [-5, 0, -5, -5, 0, 20],
    temple: [-24, 0, -24, 6, 0, -24],
    railyard: [-40, 0, -6, -10, 0, -6],
  };
  const seen: string[] = [];
  for (const map of Object.keys(spots)) {
    await live(host);
    await live(guest);
    const s = await state(guest);
    expect(s.map).toBe(map);
    seen.push(s.map!);
    const spot = spots[map];
    await place(host, 0, spot[0], spot[1], spot[2]);
    await place(host, 1, spot[3], spot[4], spot[5]);
    await host.waitForTimeout(600);
    expect(await shoot(host, 'head'), map).toBe(true);
    await expect.poll(async () => (await state(host)).phase, { timeout: 8000 }).not.toBe('live');
  }
  expect(seen).toEqual(Object.keys(spots));
  await context.close();
});

test('the landing page starts a match against bots, and the bot plays', async ({ page }) => {
  test.setTimeout(420000);
  await page.goto('');
  await page.getByRole('button', { name: 'Play against bots' }).click();
  await page.getByRole('radio', { name: /Desert/i }).check();
  await page.getByRole('radio', { name: '3', exact: true }).check();
  await page.getByRole('button', { name: 'Start match' }).click();
  await live(page);
  // Stand in the market street (again after each new round, since spawns are random): the bot
  // should find us and shoot at us within 90 s of game time. (Counted in game time: in a slow
  // headless browser the simulation can run well behind the wall clock.)
  await expect.poll(async () => page.evaluate(() => {
    type P = { hp: number; alive: boolean; lastShot: number; x: number; z: number };
    const g = (window as unknown as { __sniper: { sim: { players: P[]; tick: number; match: { round: number; phase: string } } | null; debugTeleport(i: number, x: number, y: number, z: number): void; planted?: number } }).__sniper;
    if (!g.sim) return false;
    const [me, bot] = g.sim.players;
    if (g.sim.match.phase === 'live' && g.planted !== g.sim.match.round) {
      g.debugTeleport(0, -20, 0, 0);
      g.planted = g.sim.match.round;
    }
    if (me.hp < 100 || !me.alive || bot.lastShot > 0) return 'found';
    return g.sim.tick / 64 > 95 ? 'not found in 90 s of play' : 'looking';
  }), { timeout: 400000, intervals: [1000] }).toBe('found');
});

test('a rifle skin chosen on the setup screen is kept and shown to other players', async ({ browser }) => {
  const context = await browser.newContext();
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  await open(host, `host=1&name=Ana&${room}`);
  await open(guest, `name=Bo&${room}`);
  await expect(guest.getByText(/Waiting for Ana/)).toBeVisible({ timeout: 15000 });
  await guest.locator('.setup').getByText('Neon Circuit').click();
  await host.locator('.setup').getByText('Gilded').click();
  await start(host, /Test Range/, '3', 1);
  await live(guest);
  const skins = (page: Page) => page.evaluate(() => (window as unknown as { __sniper: { skins: number[] } }).__sniper.skins);
  // Gilded is skin 7, Neon Circuit 8; the bot gets one of its own.
  await expect.poll(() => skins(host), { timeout: 8000 }).toEqual([7, 8, expect.any(Number)]);
  await expect.poll(() => skins(guest), { timeout: 8000 }).toEqual([7, 8, expect.any(Number)]);
  // (Both pages share one browser profile, so check the page's own setting, not storage.)
  expect(await guest.evaluate(() => (window as unknown as { __sniper: { prefs: { skin: string } } }).__sniper.prefs.skin)).toBe('neon');
  await context.close();
});

test('each player keeps their own scope, and the host\'s weather reaches the guest', async ({ browser }) => {
  const context = await browser.newContext();
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  await open(host, `host=1&name=Ana&${room}`);
  await open(guest, `name=Bo&${room}`);
  await expect(guest.getByText(/Waiting for Ana/)).toBeVisible({ timeout: 15000 });
  await guest.locator('.setup').getByText('Thermal 4×').click();
  await host.locator('.setup').getByText('Prism 3×').click();
  await start(host, /Test Range/, '3');
  await live(guest);
  type G = { scopes: number[]; weather: { events: { kind: string; strength: number }[]; wind: { x: number; z: number } }; debugWeather(k: string): boolean };
  const scopes = (page: Page) => page.evaluate(() => (window as unknown as { __sniper: G }).__sniper.scopes);
  // Prism is scope 4, Thermal 5.
  await expect.poll(() => scopes(host), { timeout: 8000 }).toEqual([4, 5]);
  await expect.poll(() => scopes(guest), { timeout: 8000 }).toEqual([4, 5]);
  await host.evaluate(() => (window as unknown as { __sniper: G }).__sniper.debugWeather('blizzard'));
  await expect.poll(() => guest.evaluate(() => {
    const w = (window as unknown as { __sniper: G }).__sniper.weather;
    return w.events.some(e => e.kind === 'blizzard' && e.strength > 0.5) && Math.hypot(w.wind.x, w.wind.z) > 1;
  }), { timeout: 15000 }).toBe(true);
  await expect(guest.getByText('Blizzard', { exact: true })).toBeVisible();
  await context.close();
});
