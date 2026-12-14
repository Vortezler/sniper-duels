// Development harness: a stand-in for the Game Hub lobby page that needs no Supabase.
// It serves http://127.0.0.1:4175/game-hub/ (an allowed local hub origin), opens the game
// in 2–4 iframes (a host and guests) and does the hub's part of the launch the same way the
// real hub does: the `sniper-duels-ready` / `sniper-duels-connect` handshake with the member
// list, passing connection setup between ports (tagged with the sender's key), the relay
// (one host lane all guests read, one lane per guest the host reads, with the hub relay's
// packet checks and rate limit) and roster updates when a guest leaves.
//
//   npm run dev                  (game on http://127.0.0.1:5179)
//   npm run fake-hub             then open http://127.0.0.1:4175/game-hub/?players=3
//   ...&relay=1                  disables WebRTC in the games (nodirect=1) to use the relay
import { createServer } from 'node:http';

const GAME = 'http://127.0.0.1:5179/sniper-duels/';

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Fake Game Hub</title>
<style>body{margin:0;font:13px system-ui;background:#111;color:#ddd}main{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:6px;height:calc(100vh - 28px)}
iframe{width:100%;height:100%;border:0;background:#000}#log{height:28px;line-height:28px;padding:0 8px;white-space:nowrap;overflow:hidden}</style></head>
<body><div id="log">starting…</div><main id="frames"></main>
<script type="module">
const GAME = ${JSON.stringify(GAME)};
const params = new URLSearchParams(location.search);
const relay = params.get('relay') === '1';
const count = Math.max(2, Math.min(4, Number(params.get('players')) || 2));
const NAMES = ['Ana', 'Bo', 'Cy', 'Di'];
const key = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const stats = window.hubStats = { signals: 0, relayPackets: { host: 0, guests: 0 }, dropped: 0, connects: Array(count).fill(0) };
const log = () => document.getElementById('log').textContent =
  (relay ? 'relay mode · ' : 'direct mode · ') + 'connects ' + stats.connects.join('/') + ' · signals ' + stats.signals
  + ' · relay packets host→guests ' + stats.relayPackets.host + ' guests→host ' + stats.relayPackets.guests + ' · dropped ' + stats.dropped;
const seats = NAMES.slice(0, count).map((name, i) => {
  const frame = document.createElement('iframe');
  frame.title = name + (i ? '' : ' (host)');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock');
  frame.allow = 'fullscreen';
  document.getElementById('frames').append(frame);
  return { name, key: key(), frame, host: i === 0, launch: crypto.randomUUID(), port: null, relay: false, tokens: 3, refill: performance.now(), gone: false };
});
const members = () => seats.filter(s => !s.gone).map(s => ({ key: s.key, name: s.name }));
window.hubSeats = seats;
// Dev builds answer test calls: await frameCall(0, 'state'), frameCall(0, 'start', { map, target, bots }).
let callId = 0;
const pending = new Map();
window.addEventListener('message', e => { if (e.data?.type === 'sniper-debug-result') { pending.get(e.data.id)?.(e.data.result); pending.delete(e.data.id); } });
window.frameCall = (i, call, ...args) => new Promise(resolve => {
  const id = ++callId;
  pending.set(id, resolve);
  seats[i].frame.contentWindow.postMessage({ type: 'sniper-debug', id, call, args }, new URL(GAME).origin);
  setTimeout(() => { if (pending.delete(id)) resolve('(no answer)'); }, 3000);
});
for (const s of seats) {
  const url = new URL(GAME);
  url.hash = new URLSearchParams({ 'game-hub': s.launch, parent: location.origin, ...(relay ? { nodirect: '1' } : {}) }).toString();
  s.frame.src = url.href;
}
const hostSeat = seats[0];
window.addEventListener('message', event => {
  const i = seats.findIndex(s => event.source === s.frame.contentWindow);
  if (i < 0 || event.origin !== new URL(GAME).origin || event.data?.type !== 'sniper-duels-ready' || event.data.launch !== seats[i].launch) return;
  const s = seats[i];
  if (s.gone) return;
  s.port?.close();
  s.relay = false;
  const channel = new MessageChannel();
  s.port = channel.port1;
  const bound = s.port;
  stats.connects[i]++;
  bound.onmessage = ({ data }) => {
    if (bound !== s.port || s.gone) return;
    if (data?.type === 'signal' && data.message && JSON.stringify(data.message).length <= 24000) {
      stats.signals++;
      // The host's setup goes to every guest (each keeps what is addressed to it); a guest's goes to the host.
      const to = s.host ? seats.filter(t => !t.host && !t.gone) : [hostSeat];
      for (const t of to) t.port?.postMessage({ type: 'signal', from: s.key, message: data.message });
    } else if (data?.type === 'relay-start') {
      s.relay = true;
      bound.postMessage({ type: 'relay-open' });
    } else if (data?.type === 'relay-packet') {
      const env = data.envelope;
      const now = performance.now();
      s.tokens = Math.min(3, s.tokens + (now - s.refill) * 0.014);
      s.refill = now;
      if (!s.relay || env?.packet?.t !== (s.host ? 'snap' : 'cmd') || typeof env.epoch !== 'string' || env.epoch.length !== 36
        || JSON.stringify(env).length > 16000 || s.tokens < 1) { stats.dropped++; return; }
      s.tokens -= 1;
      if (s.host) {
        stats.relayPackets.host++;
        for (const t of seats) if (!t.host && !t.gone && t.relay) t.port?.postMessage({ type: 'relay-packet', from: s.key, envelope: env });
      } else {
        stats.relayPackets.guests++;
        if (hostSeat.relay) hostSeat.port?.postMessage({ type: 'relay-packet', from: s.key, envelope: env });
      }
    } else if (data?.type === 'exit') {
      if (s.host) {
        for (const t of seats) t.port?.postMessage({ type: 'ended', message: 'The lobby has ended. Return to Game Hub.' });
      } else {
        // A guest leaving the room: everyone else carries on with a shorter member list.
        s.gone = true;
        s.port?.close();
        s.frame.remove();
        for (const t of seats) if (!t.gone) t.port?.postMessage({ type: 'roster', members: members() });
      }
    }
  };
  s.frame.contentWindow.postMessage({ type: 'sniper-duels-connect', launch: s.launch, host: s.host, self: s.key, members: members() },
    new URL(GAME).origin, [channel.port2]);
});
setInterval(log, 500);
</script></body></html>`;

createServer((req, res) => {
  if (req.url?.startsWith('/game-hub/')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(page);
  } else {
    res.writeHead(302, { location: '/game-hub/' });
    res.end();
  }
}).listen(4175, '127.0.0.1', () => console.log('Fake Game Hub on http://127.0.0.1:4175/game-hub/?players=3 (add &relay=1 for the relay)'));
