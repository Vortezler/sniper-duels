import './style.css';
import { initPhysics } from './sim/physics';
import { connectHubLaunch, hubUrl } from './net/hub';
import { LocalTransport } from './net/local';
import { OfflineTransport } from './net/offline';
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
  // Opened directly (not from a Game Hub lobby): play bots here, or find friends in Game Hub.
  const startBot = async () => {
    await physicsReady;
    const transport = new OfflineTransport(location.pathname);
    play(transport, () => transport.start());
  };
  if (params.get('play') === 'bot') await startBot();
  else {
    const { panel } = notice('A sniper free-for-all. Play against as many bots as you like here, or with up to three friends (and bots) from a Game Hub lobby.');
    const actions = document.createElement('div');
    actions.className = 'actions';
    const bot = document.createElement('button');
    bot.type = 'button';
    bot.className = 'button';
    bot.textContent = 'Play against bots';
    bot.onclick = () => { panel.remove(); void startBot(); };
    const hub = document.createElement('a');
    hub.className = 'secondary';
    hub.href = hubUrl();
    hub.textContent = 'Play friends in Game Hub';
    actions.append(bot, hub);
    panel.append(actions);
    bot.focus();
  }
}
