import './style.css';
import { initPhysics } from './sim/physics';
import { connectHubLaunch, hubUrl } from './net/hub';
import { LocalTransport } from './net/local';
import type { Transport } from './net/transport';
import { Game } from './game';

const app = document.getElementById('app')!;
const base = import.meta.env.BASE_URL;

function notice(message: string, link?: { href: string; text: string }) {
  const panel = document.createElement('section');
  panel.className = 'panel landing';
  const h = document.createElement('h1');
  h.textContent = 'Sniper Duels';
  const p = document.createElement('p');
  p.setAttribute('role', 'status');
  p.textContent = message;
  panel.append(h, p);
  if (link) {
    const a = document.createElement('a');
    a.className = 'button';
    a.href = link.href;
    a.textContent = link.text;
    panel.append(a);
  }
  app.append(panel);
  return { panel, p };
}

// The game must attach its transport handlers in the same task the transport arrives in, or a
// quick reconnect could open before it listens, so physics is loaded before connecting.
const physicsReady = initPhysics();

function play(transport: Transport, start?: () => void) {
  const game = new Game(app, { transport, base, dev: import.meta.env.DEV });
  start?.();
  window.addEventListener('pagehide', event => {
    if (!event.persisted) game.destroy();
  }, { once: true });
}

const params = new URLSearchParams(location.search);
if (new URLSearchParams(location.hash.slice(1)).has('game-hub')) {
  const { panel, p } = notice('Connecting to Game Hub…');
  try {
    // Answer the hub only once the game can start straight away.
    await physicsReady;
    const transport = await connectHubLaunch()!;
    panel.remove();
    play(transport);
  } catch (error) {
    p.textContent = error instanceof Error ? error.message : 'The match could not open.';
  }
} else if (import.meta.env.DEV && params.get('dev') === 'local') {
  await physicsReady;
  const transport = new LocalTransport(params);
  play(transport, () => transport.start());
} else {
  notice('Sniper Duels is a two-player match. Create or join a lobby in Game Hub, start the match, then choose Open match.',
    { href: hubUrl(), text: 'Open Game Hub' });
}
