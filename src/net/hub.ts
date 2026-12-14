// Game Hub launch: the hub opens this page in an iframe with `#game-hub=<launch>&parent=<origin>`,
// we answer `sniper-duels-ready`, and it hands over a MessagePort with `sniper-duels-connect`.
// Only the exact published hub origin (or the local hub ports on 127.0.0.1) is accepted.
import { PeerSession, type Launch } from './peer';
import { MAX_PEOPLE, type Member, type Transport } from './transport';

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
  readonly self: string;
  readonly exitUrl = hubUrl();
  onPacket?: (packet: unknown, from: string) => void;
  onOpen?: (key: string) => void;
  onDrop?: (key: string) => void;
  onRoster?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;

  constructor(private peer: PeerSession) {
    this.host = peer.launch.host;
    this.self = peer.launch.self;
    peer.onPacket = (p, from) => this.onPacket?.(p, from);
    peer.onOpen = key => this.onOpen?.(key);
    peer.onDrop = key => this.onDrop?.(key);
    peer.onRoster = () => this.onRoster?.();
    peer.onStatus = m => this.onStatus?.(m);
    peer.onEnd = m => this.onEnd?.(m);
  }

  get members() {
    return this.peer.members;
  }

  get connected() {
    return this.peer.connected;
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

/** Cleans the member list the hub sent: host first, at most four, short names. */
export function readMembers(raw: unknown): Member[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_PEOPLE) return null;
  const out: Member[] = [];
  for (const m of raw) {
    if (typeof m?.key !== "string" || !/^[0-9a-f]{8,64}$/.test(m.key)) return null;
    const name = typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 24) : "Player";
    out.push({ key: m.key, name });
  }
  return new Set(out.map(m => m.key)).size === out.length ? out : null;
}

/** Null when this page was not opened by Game Hub. */
export function connectHubLaunch(): Promise<HubTransport> | null {
  const params = new URLSearchParams(location.hash.slice(1));
  const launch = params.get("game-hub");
  if (!launch) return null;
  const origin = params.get("parent") ?? "";
  const parent = window.parent !== window ? window.parent : (window.opener as Window | null);
  if (!parent || !allowedHub(origin) || !/^[0-9a-f-]{36}$/.test(launch)) {
    return Promise.reject(new Error("Open the match from its Game Hub lobby."));
  }
  // Testing aid: `nodirect=1` in the fragment forces the relay, like a network without WebRTC.
  const disableDirect = params.get("nodirect") === "1";
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", accept);
      reject(new Error("The lobby did not respond. Reopen the match from Game Hub."));
    }, 12000);
    function accept(event: MessageEvent) {
      const d = event.data;
      if (event.origin !== origin || event.source !== parent || d?.type !== "sniper-duels-connect"
        || d.launch !== launch || event.ports.length !== 1 || typeof d.host !== "boolean") return;
      const members = readMembers(d.members);
      if (!members || typeof d.self !== "string" || !members.some(m => m.key === d.self)
        || (d.host !== (members[0].key === d.self))) return;
      clearTimeout(timer);
      window.removeEventListener("message", accept);
      const info: Launch = { host: d.host, self: d.self, members };
      resolve(new HubTransport(new PeerSession(event.ports[0], info, disableDirect)));
    }
    window.addEventListener("message", accept);
    parent.postMessage({ type: "sniper-duels-ready", launch }, origin);
  });
}
