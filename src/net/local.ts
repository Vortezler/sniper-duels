// Development stand-in for Game Hub: tabs on the same origin talk over a BroadcastChannel.
// `?dev=local&host=1` hosts, `?dev=local` joins (up to three guests). Optional `lag` (ms, one
// way), `loss` (0..1) and `relay=1` (hub relay send rates) imitate real networks.
import { MAX_PEOPLE, type Member, type Transport } from './transport';

interface Wire {
  kind: 'hello' | 'welcome' | 'packet' | 'bye' | 'full';
  from: string;
  to?: string;
  name?: string;
  members?: Member[];
  packet?: unknown;
  /** On bye: the player chose to leave (not just a reload). */
  leave?: boolean;
}

export class LocalTransport implements Transport {
  readonly host: boolean;
  readonly self: string;
  members: Member[] = [];
  readonly connected = new Set<string>();
  readonly relayed: boolean;
  readonly exitUrl = location.pathname;
  onPacket?: (packet: unknown, from: string) => void;
  onOpen?: (key: string) => void;
  onDrop?: (key: string) => void;
  onRoster?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;
  private channel: BroadcastChannel;
  /** Tab id: a reloaded guest keeps its key (in sessionStorage) but gets a new tab id. */
  private tab = crypto.randomUUID();
  private hostTab = '';
  private tabs = new Map<string, string>();
  private timer = 0;
  private lag: number;
  private loss: number;
  private closed = false;
  private name: string;

  constructor(params: URLSearchParams) {
    this.host = params.get('host') === '1';
    this.relayed = params.get('relay') === '1';
    this.lag = Math.max(0, Math.min(1000, Number(params.get('lag')) || 0));
    this.loss = Math.max(0, Math.min(0.5, Number(params.get('loss')) || 0));
    const room = (params.get('room') || 'default').slice(0, 32);
    this.channel = new BroadcastChannel('sniper-duels-local-' + room);
    this.name = (params.get('name') || (this.host ? 'Host' : 'Guest')).slice(0, 24);
    const stored = sessionStorage.getItem('sniper-duels-local-key-' + room);
    this.self = this.host ? 'host' : stored ?? crypto.randomUUID().slice(0, 12);
    if (!this.host) sessionStorage.setItem('sniper-duels-local-key-' + room, this.self);
    this.members = this.host ? [{ key: this.self, name: this.name }] : [];
    this.channel.onmessage = ({ data }: MessageEvent<Wire>) => this.receive(data);
    window.addEventListener('pagehide', () => this.close());
  }

  /** Starts looking for the other tabs. Call after the handlers are set. */
  start() {
    this.onStatus?.(this.host ? '' : 'Looking for the host tab (?dev=local&host=1)…');
    if (!this.host) {
      const hello = () => { if (!this.hostTab) this.post({ kind: 'hello', from: this.tab, name: this.name, members: [{ key: this.self, name: this.name }] }); };
      hello();
      this.timer = window.setInterval(hello, 500);
    }
  }

  private post(w: Wire) {
    if (!this.closed) this.channel.postMessage(w);
  }

  private keyOfTab(tab: string) {
    for (const [key, t] of this.tabs) if (t === tab) return key;
    return '';
  }

  private receive(w: Wire) {
    if (this.closed || !w || w.from === this.tab || (w.to && w.to !== this.tab)) return;
    if (this.host && w.kind === 'hello') {
      const key = w.members?.[0]?.key ?? '';
      if (!key) return;
      const known = this.members.some(m => m.key === key);
      if (!known && this.members.length >= MAX_PEOPLE) {
        this.post({ kind: 'full', from: this.tab, to: w.from });
        return;
      }
      if (!known) {
        this.members = [...this.members, { key, name: w.name ?? 'Guest' }];
        this.onRoster?.();
      }
      this.tabs.set(key, w.from);
      this.post({ kind: 'welcome', from: this.tab, to: w.from, members: this.members });
      if (!this.connected.has(key)) {
        this.connected.add(key);
        this.onOpen?.(key);
      }
    } else if (!this.host && w.kind === 'welcome' && !this.hostTab) {
      this.hostTab = w.from;
      this.members = w.members ?? [];
      clearInterval(this.timer);
      this.onStatus?.('');
      this.onOpen?.(this.members[0]?.key ?? 'host');
    } else if (!this.host && w.kind === 'full') {
      clearInterval(this.timer);
      this.onEnd?.('The match is full (four people).');
    } else if (w.kind === 'packet') {
      const from = this.host ? this.keyOfTab(w.from) : w.from === this.hostTab ? this.members[0]?.key ?? 'host' : '';
      if (!from || Math.random() < this.loss) return;
      const deliver = () => !this.closed && this.onPacket?.(w.packet, from);
      if (this.lag) setTimeout(deliver, this.lag * (0.9 + Math.random() * 0.2));
      else deliver();
    } else if (w.kind === 'bye') {
      if (this.host) {
        // A guest tab reloading keeps its seat; choosing to leave gives it up.
        const key = this.keyOfTab(w.from);
        if (!key) return;
        this.connected.delete(key);
        this.tabs.delete(key);
        if (w.leave) {
          this.members = this.members.filter(m => m.key !== key);
          this.onRoster?.();
        } else this.onDrop?.(key);
      } else if (w.from === this.hostTab) this.onEnd?.('The host left the match.');
    }
  }

  send(packet: object) {
    // Lag and loss are applied once, by the receiving tab.
    if (this.host) {
      for (const tab of this.tabs.values()) this.post({ kind: 'packet', from: this.tab, to: tab, packet });
    } else if (this.hostTab) this.post({ kind: 'packet', from: this.tab, to: this.hostTab, packet });
  }

  close(leave = false) {
    if (this.closed) return;
    if (this.host) for (const tab of this.tabs.values()) this.post({ kind: 'bye', from: this.tab, to: tab, leave: true });
    else if (this.hostTab) this.post({ kind: 'bye', from: this.tab, to: this.hostTab, leave });
    this.closed = true;
    clearInterval(this.timer);
    this.channel.close();
  }
}
