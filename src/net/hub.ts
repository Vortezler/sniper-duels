// Game Hub launch: the hub opens this page in an iframe with `#game-hub=<launch>&parent=<origin>`,
// we answer `sniper-duels-ready`, and it hands over a MessagePort with `sniper-duels-connect`.
// Only the exact published hub origin (or the local hub ports on 127.0.0.1) is accepted.
import { PeerMatch, type Launch } from './peer';
import type { Transport } from './transport';

export const PUBLISHED_HUB = 'https://kumori1313.github.io';
export const LOCAL_HUBS = ['http://127.0.0.1:5173', 'http://127.0.0.1:4175'];

export function allowedHub(origin: string, hostname = location.hostname) {
  return origin === PUBLISHED_HUB || (hostname === '127.0.0.1' && LOCAL_HUBS.includes(origin));
}

export function hubUrl(): string {
  const parent = new URLSearchParams(location.hash.slice(1)).get('parent');
  if (location.hostname === '127.0.0.1' && parent && LOCAL_HUBS.includes(parent)) return parent + '/game-hub/?game=sniper-duels';
  return PUBLISHED_HUB + '/game-hub/?game=sniper-duels';
}

export class HubTransport implements Transport {
  readonly host: boolean;
  readonly names: [string, string];
  readonly exitUrl = hubUrl();
  onPacket?: (packet: unknown) => void;
  onOpen?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;

  constructor(private peer: PeerMatch) {
    this.host = peer.launch.host;
    const clean = (s: unknown, d: string) => (typeof s === 'string' && s.trim() ? s.slice(0, 24) : d);
    this.names = [clean(peer.launch.hostName, 'Host'), clean(peer.launch.peerName, 'Guest')];
    peer.onPacket = p => this.onPacket?.(p);
    peer.onOpen = () => this.onOpen?.();
    peer.onStatus = m => this.onStatus?.(m);
    peer.onEnd = m => this.onEnd?.(m);
  }

  get relayed() {
    return this.peer.relayed;
  }

  send(packet: object) {
    this.peer.send(packet);
  }

  close(leave = false) {
    this.peer.close(leave);
  }
}

/** Null when this page was not opened by Game Hub. */
export function connectHubLaunch(): Promise<HubTransport> | null {
  const params = new URLSearchParams(location.hash.slice(1));
  const launch = params.get('game-hub');
  if (!launch) return null;
  const origin = params.get('parent') ?? '';
  const parent = window.parent !== window ? window.parent : (window.opener as Window | null);
  if (!parent || !allowedHub(origin) || !/^[0-9a-f-]{36}$/.test(launch)) {
    return Promise.reject(new Error('Open the match from its Game Hub lobby.'));
  }
  // Testing aid: `nodirect=1` in the fragment forces the relay, like a network without WebRTC.
  const disableDirect = params.get('nodirect') === '1';
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', accept);
      reject(new Error('The lobby did not respond. Reopen the match from Game Hub.'));
    }, 12000);
    function accept(event: MessageEvent) {
      if (event.origin !== origin || event.source !== parent || event.data?.type !== 'sniper-duels-connect'
        || event.data.launch !== launch || event.ports.length !== 1 || typeof event.data.host !== 'boolean') return;
      clearTimeout(timer);
      window.removeEventListener('message', accept);
      const info: Launch = { host: event.data.host, hostName: event.data.hostName, peerName: event.data.peerName };
      resolve(new HubTransport(new PeerMatch(event.ports[0], info, disableDirect)));
    }
    window.addEventListener('message', accept);
    parent.postMessage({ type: 'sniper-duels-ready', launch }, origin);
  });
}
