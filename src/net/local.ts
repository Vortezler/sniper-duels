// Development stand-in for Game Hub: two tabs on the same origin talk over a
// BroadcastChannel. `?dev=local&host=1` hosts, `?dev=local` joins. Optional `lag` (ms, one
// way), `loss` (0..1) and `relay=1` (hub relay send rates) imitate real networks.
import type { Transport } from './transport';

interface Wire {
  kind: 'hello' | 'welcome' | 'packet' | 'bye';
  from: string;
  to?: string;
  names?: [string, string];
  packet?: unknown;
  /** On bye: the player chose to leave (not just a reload). */
  leave?: boolean;
}

export class LocalTransport implements Transport {
  readonly host: boolean;
  names: [string, string] = ['Host', 'Guest'];
  readonly relayed: boolean;
  readonly exitUrl = location.pathname;
  onPacket?: (packet: unknown) => void;
  onOpen?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;
  private channel: BroadcastChannel;
  private id = crypto.randomUUID();
  private peer = '';
  private timer = 0;
  private lag: number;
  private loss: number;
  private closed = false;

  constructor(params: URLSearchParams) {
    this.host = params.get('host') === '1';
    this.relayed = params.get('relay') === '1';
    this.lag = Math.max(0, Math.min(1000, Number(params.get('lag')) || 0));
    this.loss = Math.max(0, Math.min(0.5, Number(params.get('loss')) || 0));
    const room = (params.get('room') || 'default').slice(0, 32);
    this.channel = new BroadcastChannel('sniper-duels-local-' + room);
    const own = (params.get('name') || (this.host ? 'Host' : 'Guest')).slice(0, 24);
    this.names = this.host ? [own, 'Guest'] : ['Host', own];
    this.channel.onmessage = ({ data }: MessageEvent<Wire>) => this.receive(data);
    window.addEventListener('pagehide', () => this.close());
  }

  /** Starts looking for the other tab. Call after the handlers are set. */
  start() {
    this.onStatus?.(this.host ? 'Waiting for the guest tab (?dev=local)…' : 'Looking for the host tab (?dev=local&host=1)…');
    if (!this.host) {
      const hello = () => { if (!this.peer) this.post({ kind: 'hello', from: this.id, names: this.names }); };
      hello();
      this.timer = window.setInterval(hello, 500);
    }
  }

  private post(w: Wire) {
    if (!this.closed) this.channel.postMessage(w);
  }

  private receive(w: Wire) {
    if (this.closed || !w || w.from === this.id || (w.to && w.to !== this.id)) return;
    if (this.host && w.kind === 'hello') {
      const fresh = this.peer !== w.from;
      this.peer = w.from;
      this.names = [this.names[0], w.names?.[1] ?? 'Guest'];
      this.post({ kind: 'welcome', from: this.id, to: w.from, names: this.names });
      if (fresh) { this.onStatus?.(''); this.onOpen?.(); }
    } else if (!this.host && w.kind === 'welcome' && !this.peer) {
      this.peer = w.from;
      this.names = [w.names?.[0] ?? 'Host', this.names[1]];
      clearInterval(this.timer);
      this.onStatus?.('');
      this.onOpen?.();
    } else if (w.kind === 'packet' && w.from === this.peer) {
      if (Math.random() < this.loss) return;
      const deliver = () => !this.closed && this.onPacket?.(w.packet);
      if (this.lag) setTimeout(deliver, this.lag * (0.9 + Math.random() * 0.2));
      else deliver();
    } else if (w.kind === 'bye' && w.from === this.peer) {
      // Like Game Hub: a guest frame reload keeps the seat and reconnects; the host leaving or
      // anyone choosing to leave ends the match.
      if (this.host && !w.leave) {
        this.peer = '';
        this.onStatus?.('The guest tab closed. Waiting for it to come back…');
      } else this.onEnd?.('The other player left the match.');
    }
  }

  send(packet: object) {
    // Lag and loss are applied once, by the receiving tab.
    if (this.peer) this.post({ kind: 'packet', from: this.id, to: this.peer, packet });
  }

  close(leave = false) {
    if (this.closed) return;
    if (this.peer) this.post({ kind: 'bye', from: this.id, to: this.peer, leave });
    this.closed = true;
    clearInterval(this.timer);
    this.channel.close();
  }
}
