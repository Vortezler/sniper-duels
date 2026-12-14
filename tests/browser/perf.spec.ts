// Rendering cost per map: `PERF=1 npx playwright test perf` prints draw calls, triangles and the
// frame rate this browser reached. Headless browsers may render in software, so the frame rate
// is only a floor; draw calls and triangles are what to compare.
import { test } from '@playwright/test';
import { env } from './env';

test.skip(env.PERF !== '1', 'Set PERF=1 to measure.');

test('render cost per map', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const room = 'room=' + Math.random().toString(36).slice(2, 10);
  const host = await context.newPage();
  const guest = await context.newPage();
  await host.goto('?dev=local&host=1&name=Ana&' + room);
  await guest.goto('?dev=local&name=Bo&' + room);
  await guest.getByText(/Waiting for Ana/).waitFor();
  for (const map of ['Skyscrapers', 'Jungle', 'Desert Town']) {
    if (map !== 'Skyscrapers') {
      await host.reload();
      await guest.reload();
      await guest.getByText(/Waiting for Ana/).waitFor();
    }
    await host.getByRole('radio', { name: new RegExp(map) }).check();
    await host.getByRole('button', { name: 'Start match' }).click();
    await host.bringToFront();
    await host.waitForTimeout(5000);
    const r = await host.evaluate(async () => {
      const g = (window as any).__sniper;
      let frames = 0, worst = 0, last = performance.now();
      const start = last;
      await new Promise<void>(done => {
        const tick = () => {
          const now = performance.now();
          worst = Math.max(worst, now - last);
          last = now;
          frames++;
          if (now - start < 3000) requestAnimationFrame(tick); else done();
        };
        requestAnimationFrame(tick);
      });
      const info = g.renderer.info.render;
      return { fps: Math.round(frames / 3), worstMs: Math.round(worst), calls: info.calls, triangles: info.triangles, gpu: g.renderer.getContext().getParameter(0x1F01) };
    });
    console.log(map, JSON.stringify(r));
  }
  await context.close();
});
