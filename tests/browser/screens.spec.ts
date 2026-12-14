// `SHOTS=1 npx playwright test screens` saves the screenshots in docs/screenshots.
import { test, type Page } from '@playwright/test';
import { env } from './env';

test.skip(env.SHOTS !== '1', 'Set SHOTS=1 to take screenshots.');

const hook = (page: Page, code: string) => page.evaluate(code);

test('screenshots', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  const shots: [string, string, string, string][] = [
    // map, file, host placement and view, guest placement
    ['Skyscrapers', '1-skyscrapers', 'g.debugTeleport(0,-42,38,-44); g.yaw=1.74; g.pitch=-0.07;', 'g.debugTeleport(1,40,30,-30);'],
    ['Jungle', '2-jungle', 'g.debugTeleport(0,-60,0,-49); g.yaw=Math.PI/2; g.pitch=0.02;', 'g.debugTeleport(1,-38,0,-49);'],
    ['Desert Town', '3-desert-town', 'g.debugTeleport(0,-64,3.45,-12); g.yaw=1.75; g.pitch=-0.06;', 'g.debugTeleport(1,-2.8,4,2);'],
    ['Frozen Harbour', '5-frozen-harbour', 'g.debugTeleport(0,-33.5,5.2,25); g.yaw=0.93; g.pitch=-0.06;', 'g.debugTeleport(1,-2.5,3,-9);'],
    ['Red Canyon', '6-red-canyon', 'g.debugTeleport(0,-50,7.5,8); g.yaw=1.41; g.pitch=-0.08;', 'g.debugTeleport(1,1.5,6.5,-2);'],
    ['Moonlit Temple', '7-moonlit-temple', 'g.debugTeleport(0,-26,0,-26); g.yaw=2.3; g.pitch=0.06;', 'g.debugTeleport(1,-13,2.2,-10);'],
    ['Rail Yard', '8-rail-yard', 'g.debugTeleport(0,-56,5.5,-43); g.yaw=2.2; g.pitch=-0.07;', 'g.debugTeleport(1,-30,1.1,0);'],
  ];
  for (const [map, file, me, foe] of shots) {
    await host.goto('?dev=local&host=1&name=Ana&' + room);
    await guest.goto('?dev=local&name=Bo&' + room);
    await guest.getByText(/Waiting for Ana/).waitFor();
    await host.getByRole('radio', { name: new RegExp(map) }).check();
    await host.getByRole('button', { name: 'Start match' }).click();
    await host.bringToFront();
    await host.waitForTimeout(4500);
    await hook(host, `{ const g = window.__sniper; ${me} ${foe} }`);
    await host.waitForTimeout(1500);
    await host.screenshot({ path: `docs/screenshots/${file}.png` });
  }
  // Scoped (4×) view down the market street.
  await host.goto('?dev=local&host=1&name=Ana&' + room);
  await guest.goto('?dev=local&name=Bo&' + room);
  await guest.getByText(/Waiting for Ana/).waitFor();
  await host.getByRole('radio', { name: /Desert Town/ }).check();
  await host.getByRole('button', { name: 'Start match' }).click();
  await host.bringToFront();
  await host.waitForTimeout(4500);
  await hook(host, `{ const g = window.__sniper; g.debugTeleport(0,-72,0,0); g.debugTeleport(1,-14,0,0.3); g.yaw=Math.PI/2+0.005; g.pitch=0.0; g.wantZoom=1; }`);
  await host.waitForTimeout(1500);
  await host.screenshot({ path: 'docs/screenshots/4-scope.png' });
  await context.close();
});
