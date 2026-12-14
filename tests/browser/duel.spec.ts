// Two-player tests in two pages of one browser, connected by the local dev transport
// (`?dev=local`). They use the dev-only `window.__sniper` hooks to place players and aim.
import { expect, test, type Page } from '@playwright/test';

type Hooks = {
  debugState(): { round: { phase: string; score: [number, number]; map: string; result: string } | null; rtt: number; relayed: boolean };
  debugShootAt(part: 'head' | 'body'): boolean;
  debugTeleport(i: number, x: number, y: number, z: number): void;
};
const state = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as { __sniper: Hooks }).__sniper.debugState();
  return { phase: s.round?.phase, score: s.round?.score, map: s.round?.map, result: s.round?.result, rtt: s.rtt, relayed: s.relayed };
});
const shoot = (page: Page, part: 'head' | 'body') => page.evaluate(p => (window as unknown as { __sniper: Hooks }).__sniper.debugShootAt(p), part);
const place = (page: Page, i: number, x: number, y: number, z: number) =>
  page.evaluate(([i, x, y, z]) => (window as unknown as { __sniper: Hooks }).__sniper.debugTeleport(i, x, y, z), [i, x, y, z]);

async function open(page: Page, query: string) {
  await page.goto('?dev=local&' + query);
  await page.waitForFunction(() => 'sniper' in window || '__sniper' in window);
}

async function live(page: Page) {
  await expect.poll(async () => (await state(page)).phase, { timeout: 20000 }).toBe('live');
}

for (const net of ['', 'lag=75&loss=0.05&relay=1']) {
  test(`a round over the local transport${net ? ' with lag, loss and relay rates' : ''}`, async ({ browser }) => {
    const context = await browser.newContext();
    const room = 'room=' + Math.random().toString(36).slice(2, 10);
    const host = await context.newPage();
    const guest = await context.newPage();
    await open(host, `host=1&name=Ana&${room}&${net}`);
    await open(guest, `name=Bo&${room}&${net}`);
    await expect(guest.getByText('Waiting for Ana to choose the map and score…')).toBeVisible({ timeout: 15000 });

    await host.getByRole('radio', { name: /Test Range/ }).check();
    await host.getByRole('radio', { name: '3', exact: true }).check();
    await host.getByRole('button', { name: 'Start match' }).click();
    await live(host);
    await live(guest);
    if (net) expect((await state(guest)).relayed).toBe(true);

    // Guest kills the host with a head shot at 50 m (lag compensated on the host).
    await place(host, 0, -20, 0, -40);
    await place(host, 1, 30, 0, -40);
    await guest.waitForTimeout(1200);
    expect(await shoot(guest, 'head')).toBe(true);
    await expect.poll(async () => (await state(host)).score, { timeout: 8000 }).toEqual([0, 1]);
    expect((await state(guest)).result).toMatch(/Bo wins the round \(head shot\)/);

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

test('every map loads and starts a round', async ({ browser }) => {
  const context = await browser.newContext();
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  await open(host, `host=1&name=Ana&${room}`);
  await open(guest, `name=Bo&${room}`);
  await expect(guest.getByText(/Waiting for Ana/)).toBeVisible({ timeout: 15000 });
  await host.getByRole('radio', { name: /Rotate/ }).check();
  await host.getByRole('radio', { name: '3', exact: true }).check();
  await host.getByRole('button', { name: 'Start match' }).click();
  const seen: string[] = [];
  for (const map of ['skyscrapers', 'jungle', 'desert']) {
    await live(host);
    await live(guest);
    const s = await state(guest);
    expect(s.map).toBe(map);
    seen.push(s.map!);
    // End the round quickly: the guest walks off nothing; the host shoots the guest up close.
    const spot = map === 'skyscrapers' ? [-5, 40, -5, 5.5, 40, -5] : map === 'jungle' ? [-60, 0, -49, -25, 0, -49] : [-50, 0, 0, -20, 0, 0];
    await place(host, 0, spot[0], spot[1], spot[2]);
    await place(host, 1, spot[3], spot[4], spot[5]);
    await host.waitForTimeout(600);
    await shoot(host, 'head');
    await expect.poll(async () => (await state(host)).phase, { timeout: 8000 }).not.toBe('live');
  }
  expect(seen).toEqual(['skyscrapers', 'jungle', 'desert']);
  await expect.poll(async () => (await state(guest)).phase, { timeout: 10000 }).toBe('finished');
  await expect(guest.getByText('Defeat')).toBeVisible();
  await context.close();
});

test('the landing page starts a match against the bot, and the bot plays', async ({ page }) => {
  await page.goto('');
  await page.getByRole('button', { name: 'Play against a bot' }).click();
  await page.getByRole('radio', { name: /Desert/i }).check();
  await page.getByRole('radio', { name: '3', exact: true }).check();
  await page.getByRole('button', { name: 'Start match' }).click();
  await live(page);
  await expect(page.getByText('Bot', { exact: true })).toBeVisible();
  // Stand in the market street: the bot should find and hit us within a round.
  await place(page, 0, -20, 0, 0);
  await expect.poll(async () => page.evaluate(() => {
    const g = (window as unknown as { __sniper: { sim: { players: { hp: number; alive: boolean }[] } | null } }).__sniper;
    return g.sim ? g.sim.players[0].hp < 100 || !g.sim.players[0].alive : false;
  }), { timeout: 120000, intervals: [1000] }).toBe(true);
});
