// Development harness: a stand-in for the Game Hub lobby page that needs no Supabase.
// It serves http://127.0.0.1:4175/game-hub/ (an allowed local hub origin), opens the game
// twice in iframes (host and guest) and does the hub's part of the launch: the
// `sniper-duels-ready` / `sniper-duels-connect` handshake, passing connection setup between
// the two ports, and the relay (with the hub relay's packet checks and rate limit).
//
//   npm run dev                  (game on http://127.0.0.1:5179)
//   npm run fake-hub             then open http://127.0.0.1:4175/game-hub/
//   ...?relay=1                  disables WebRTC in the game (nodirect=1) to use the relay
import { createServer } from 'node:http';

const GAME = 'http://127.0.0.1:5179/sniper-duels/';

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Fake Game Hub</title>
<style>body{margin:0;font:13px system-ui;background:#111;color:#ddd}main{display:grid;grid-template-columns:1fr 1fr;gap:6px;height:calc(100vh - 28px)}
iframe{width:100%;height:100%;border:0;background:#000}#log{height:28px;line-height:28px;padding:0 8px;white-space:nowrap;overflow:hidden}</style></head>
<body><div id="log">starting…</div><main><iframe id="host" title="Host" sandbox="allow-scripts allow-same-origin allow-pointer-lock"></iframe>
<iframe id="guest" title="Guest" sandbox="allow-scripts allow-same-origin allow-pointer-lock"></iframe></main>
<script type="module">
const GAME = ${JSON.stringify(GAME)};
const relay = new URLSearchParams(location.search).get('relay') === '1';
const stats = window.hubStats = { signals: 0, relayPackets: [0, 0], dropped: 0, connects: [0, 0] };
const log = () => document.getElementById('log').textContent =
  (relay ? 'relay mode · ' : 'direct mode · ') + 'connects ' + stats.connects.join('/') + ' · signals ' + stats.signals
  + ' · relay packets host→guest ' + stats.relayPackets[0] + ' guest→host ' + stats.relayPackets[1] + ' · dropped ' + stats.dropped;
const seats = [
  { frame: document.getElementById('host'), host: true, launch: crypto.randomUUID(), port: null, relay: false, tokens: 3, refill: performance.now() },
  { frame: document.getElementById('guest'), host: false, launch: crypto.randomUUID(), port: null, relay: false, tokens: 3, refill: performance.now() },
];
for (const s of seats) {
  const url = new URL(GAME);
  url.hash = new URLSearchParams({ 'game-hub': s.launch, parent: location.origin, ...(relay ? { nodirect: '1' } : {}) }).toString();
  s.frame.src = url.href;
}
window.addEventListener('message', event => {
  const i = seats.findIndex(s => event.source === s.frame.contentWindow);
  if (i < 0 || event.origin !== new URL(GAME).origin || event.data?.type !== 'sniper-duels-ready' || event.data.launch !== seats[i].launch) return;
  const s = seats[i], other = seats[1 - i];
  s.port?.close();
  s.relay = false;
  const channel = new MessageChannel();
  s.port = channel.port1;
  const bound = s.port;
  stats.connects[i]++;
  bound.onmessage = ({ data }) => {
    if (bound !== s.port) return;
    if (data?.type === 'signal' && data.message && JSON.stringify(data.message).length <= 24000) {
      stats.signals++;
      other.port?.postMessage({ type: 'signal', message: data.message });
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
      stats.relayPackets[i]++;
      if (other.relay) other.port?.postMessage({ type: 'relay-packet', envelope: env });
    } else if (data?.type === 'exit') {
      for (const t of seats) t.port?.postMessage({ type: 'ended', message: 'The lobby has ended. Return to Game Hub.' });
    }
  };
  s.frame.contentWindow.postMessage({ type: 'sniper-duels-connect', launch: s.launch, host: s.host, hostName: 'Ana', peerName: 'Bo' },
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
}).listen(4175, '127.0.0.1', () => console.log('Fake Game Hub on http://127.0.0.1:4175/game-hub/ (add ?relay=1 for the relay)'));
