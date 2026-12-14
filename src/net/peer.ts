// WebRTC data channels between the host and each guest, set up through Game Hub, with Game
// Hub's Realtime relay as the fallback. Grown from Counter-Attack Web's src/hub/peer-match.ts
// (MIT, see THIRD_PARTY.md), with the hub message types renamed to sniper-duels-* and one
// link per guest (up to three).
//
// Hub → game (on the MessagePort): signal {from, message}, roster {members}, relay-open,
// relay-wait, relay-packet {from, envelope}, ended, error.
// Game → hub: signal {message}, relay-start, relay-packet {envelope}, exit.
// `from` is the sender's member key, filled in by the hub, so it cannot be faked by a guest.
//
// Relay: the host has one lane that every guest reads and each guest has its own lane that
// the host reads. The host's relay epoch is shared by all its relayed guests, so one host
// packet reaches all of them.
import { NET } from '../shared/constants';
import type { Member } from './transport';

interface Setup {
  kind: 'ready' | 'offer' | 'answer' | 'relay' | 'relay-ready';
  from: string;
  to?: string;
  sdp?: string;
  candidates?: RTCIceCandidateInit[];
}

export interface Launch {
  host: boolean;
  self: string;
  members: Member[];
}

const maxPacket = NET.maxPacket * 2;
const uuid = () => crypto.randomUUID();

/** One direct connection: host ↔ one guest. */
class Link {
  connection?: RTCPeerConnection;
  channel?: RTCDataChannel;
  /** Host side: the guest's epoch. Guest side: the host's offer epoch. */
  remote = '';
  /** Host side: this connection attempt's epoch. */
  epoch = uuid();
  opened = false;
  openedEpoch = '';
  relayActive = false;
  /** Guest side: the host's relay epoch. Host side: set once the guest is told to use the relay. */
  relayEpoch = '';
  fallbackTimer = 0;
  readonly remoteCandidates = new Set<string>();
  constructor(readonly key: string) {}
}

export class PeerSession {
  private links = new Map<string, Link>();
  /** Guest side: our own epoch (the host addresses us by it). */
  private epoch = uuid();
  private queue = Promise.resolve();
  private ended = false;
  private relayOpen = false;
  private relayRequested = false;
  /** Host side: the relay epoch shared by every relayed guest. */
  private hostRelayEpoch = '';
  private relayTimer = 0;
  private timeout: number;
  members: Member[];

  get relayed() {
    for (const l of this.links.values()) if (l.relayActive) return true;
    return false;
  }

  /** Keys with an open link (direct or relay). */
  readonly connected = new Set<string>();

  onPacket?: (packet: unknown, from: string) => void;
  onOpen?: (key: string) => void;
  onDrop?: (key: string) => void;
  onRoster?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;

  constructor(private port: MessagePort, public readonly launch: Launch, private disableDirect = false) {
    this.members = launch.members;
    this.timeout = window.setTimeout(() => {
      this.onStatus?.(launch.host ? '' : 'Still connecting. Make sure the host has opened the match.');
    }, 25000);
    port.onmessage = ({ data }) => this.fromHub(data);
    if (!launch.host) {
      this.links.set(this.hostKey, new Link(this.hostKey));
      this.sendSetup({ kind: 'ready', from: this.epoch });
    }
  }

  private get hostKey() {
    return this.members[0]?.key ?? '';
  }

  private fromHub(data: { type?: string; [k: string]: unknown }) {
    if (this.ended || !data) return;
    if (data.type === 'ended') {
      this.close();
      this.onEnd?.(String(data.message || 'The lobby ended.').slice(0, 200));
    } else if (data.type === 'error') {
      this.onStatus?.('Game Hub could not exchange connection details. Check the lobby tab.');
    } else if (data.type === 'roster' && Array.isArray(data.members)) {
      const members = (data.members as Member[]).filter(m => typeof m?.key === 'string' && typeof m?.name === 'string')
        .slice(0, 4).map(m => ({ key: m.key.slice(0, 64), name: m.name.slice(0, 24) }));
      if (!members.length) return;
      this.members = members;
      // Drop links to guests who left.
      for (const [key, link] of this.links) {
        if (!members.some(m => m.key === key)) {
          link.connection?.close();
          this.links.delete(key);
          this.connected.delete(key);
        }
      }
      this.onRoster?.();
    } else if (data.type === 'relay-open') {
      this.relayOpen = true;
      clearTimeout(this.relayTimer);
      for (const link of this.links.values()) this.negotiateRelay(link);
    } else if (data.type === 'relay-wait') {
      this.relayOpen = false;
      if (!this.launch.host) this.onStatus?.('Connecting through the Game Hub relay…');
      clearTimeout(this.relayTimer);
      this.relayTimer = window.setTimeout(() => {
        if (!this.relayOpen && !this.ended) this.onStatus?.('The relay is unavailable. Return to the lobby and reopen the match.');
      }, 12000);
    } else if (data.type === 'relay-packet' && typeof data.from === 'string') {
      const link = this.links.get(data.from);
      const envelope = data.envelope as { epoch?: string; packet?: unknown } | undefined;
      const epoch = this.launch.host ? this.hostRelayEpoch : link?.relayEpoch;
      if (link?.relayActive && epoch && envelope?.epoch === epoch) this.onPacket?.(envelope.packet, data.from);
    } else if (data.type === 'signal' && typeof data.from === 'string') {
      const message = data.message as Setup;
      if (typeof message?.from !== 'string') return;
      const from = data.from;
      this.queue = this.queue.then(() => this.receive(message, from)).catch(() => {
        const link = this.links.get(from);
        if (this.launch.host && link) this.requestRelay(link);
        else if (!this.launch.host) this.onStatus?.('Waiting for the host to try the Game Hub relay…');
      });
    }
  }

  private sendSetup(message: Setup) {
    if (!this.ended) this.port.postMessage({ type: 'signal', message });
  }

  private makeConnection(link: Link) {
    link.connection?.close();
    link.channel = undefined;
    link.remoteCandidates.clear();
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }],
    });
    link.connection = pc;
    pc.onconnectionstatechange = () => {
      if (link.connection !== pc || this.ended) return;
      if (pc.connectionState === 'connected' && link.channel?.readyState === 'open') {
        clearTimeout(link.fallbackTimer);
        if (!this.launch.host) this.onStatus?.('');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.launch.host) this.onStatus?.('Peer connection interrupted. Waiting for the host…');
        else if (link.opened) {
          this.connected.delete(link.key);
          this.onDrop?.(link.key);
          clearTimeout(link.fallbackTimer);
          const epoch = link.epoch;
          link.fallbackTimer = window.setTimeout(() => {
            if (link.connection === pc && link.epoch === epoch && pc.connectionState !== 'connected') this.requestRelay(link);
          }, 5000);
        }
      }
    };
    return pc;
  }

  private bindChannel(link: Link, channel: RTCDataChannel) {
    link.channel = channel;
    channel.onopen = () => {
      if (this.ended || link.channel !== channel || link.relayActive) return;
      clearTimeout(link.fallbackTimer);
      this.activate(link, this.launch.host ? link.epoch : link.remote);
    };
    channel.onmessage = event => {
      if (this.ended || link.relayActive || link.channel !== channel || typeof event.data !== 'string' || event.data.length > maxPacket) return;
      let packet: unknown;
      try { packet = JSON.parse(event.data); } catch { return; }
      this.onPacket?.(packet, link.key);
    };
  }

  private activate(link: Link, epoch: string) {
    clearTimeout(this.timeout);
    if (!this.launch.host) this.onStatus?.('');
    const fresh = !link.opened || link.openedEpoch !== epoch;
    link.opened = true;
    link.openedEpoch = epoch;
    this.connected.add(link.key);
    if (fresh) this.onOpen?.(link.key);
  }

  /** Host: move one guest to the relay. Guest: follow the host there. */
  private requestRelay(link: Link, hostEpoch?: string) {
    if (this.ended) return;
    if (this.launch.host) {
      if (link.relayEpoch && link.relayEpoch === this.hostRelayEpoch) return;
      this.hostRelayEpoch ||= uuid();
      link.relayEpoch = this.hostRelayEpoch;
    } else {
      if (!hostEpoch || link.relayEpoch === hostEpoch) return;
      link.relayEpoch = hostEpoch;
      this.onStatus?.('Connecting through the Game Hub relay…');
    }
    clearTimeout(link.fallbackTimer);
    link.relayActive = false;
    link.connection?.close();
    link.connection = undefined;
    link.channel = undefined;
    clearTimeout(this.timeout);
    if (!this.relayRequested) {
      this.relayRequested = true;
      this.port.postMessage({ type: 'relay-start' });
    }
    this.negotiateRelay(link);
  }

  private negotiateRelay(link: Link) {
    if (this.ended || !this.relayOpen || !link.relayEpoch) return;
    if (this.launch.host) {
      if (link.remote) this.sendSetup({ kind: 'relay', from: link.relayEpoch, to: link.remote });
    } else {
      this.sendSetup({ kind: 'relay-ready', from: this.epoch, to: link.relayEpoch });
      link.relayActive = true;
      this.activate(link, link.relayEpoch);
    }
  }

  private async sendDescription(link: Link, pc: RTCPeerConnection, kind: 'offer' | 'answer', from: string, to: string) {
    const description = kind === 'offer' ? await pc.createOffer() : await pc.createAnswer();
    if (link.connection !== pc || this.ended) return;
    const candidates: RTCIceCandidateInit[] = [];
    let published = false;
    let flushTimer = 0;
    const publish = () => {
      flushTimer = 0;
      if (!published || link.connection !== pc || this.ended) return;
      this.sendSetup({ kind, from, to, sdp: pc.localDescription?.sdp ?? description.sdp, candidates });
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || link.connection !== pc || candidates.length >= 24) return;
      candidates.push(candidate.toJSON());
      if (!flushTimer) flushTimer = window.setTimeout(publish, 100);
    };
    await pc.setLocalDescription(description);
    published = true;
    clearTimeout(flushTimer);
    publish();
  }

  private async addCandidates(link: Link, pc: RTCPeerConnection, message: Setup) {
    if (!Array.isArray(message.candidates)) return;
    for (const candidate of message.candidates.slice(0, 24)) {
      if (link.connection !== pc || this.ended) return;
      if (!candidate || typeof candidate.candidate !== 'string' || candidate.candidate.length > 1024) continue;
      const key = candidate.candidate;
      if (link.remoteCandidates.has(key) || pc.remoteDescription?.sdp.includes(key)) continue;
      link.remoteCandidates.add(key);
      try { await pc.addIceCandidate(candidate); } catch { /* unusable candidate */ }
    }
  }

  private async receive(message: Setup, from: string) {
    if (this.ended) return;
    if (this.launch.host) {
      if (from === this.hostKey || !this.members.some(m => m.key === from)) return;
      let link = this.links.get(from);
      if (!link) { link = new Link(from); this.links.set(from, link); }
      if (message.from !== link.remote) {
        // A guest (re)announcing itself: start a fresh connection to it.
        if (message.kind !== 'ready' && message.kind !== 'answer' && message.kind !== 'relay-ready') return;
        link.remote = message.from;
        link.epoch = uuid();
        link.relayEpoch = '';
        link.relayActive = false;
        clearTimeout(link.fallbackTimer);
        if (this.disableDirect) {
          this.requestRelay(link);
          return;
        }
        const target = link, epoch = link.epoch;
        link.fallbackTimer = window.setTimeout(() => { if (target.epoch === epoch) this.requestRelay(target); }, 18000);
        const pc = this.makeConnection(link);
        this.bindChannel(link, pc.createDataChannel('match'));
        await this.sendDescription(link, pc, 'offer', epoch, message.from);
      } else if (message.kind === 'relay-ready' && message.to === this.hostRelayEpoch && link.relayEpoch === this.hostRelayEpoch && this.relayOpen) {
        link.relayActive = true;
        this.activate(link, link.relayEpoch);
      } else if (message.kind === 'answer' && message.to === link.epoch && message.sdp && link.connection) {
        const pc = link.connection;
        if (pc.signalingState === 'have-local-offer') await pc.setRemoteDescription({ type: 'answer', sdp: message.sdp });
        await this.addCandidates(link, pc, message);
      }
      return;
    }
    // Guest: only the host talks to us, and only messages addressed to our epoch count.
    const link = this.links.get(this.hostKey);
    if (from !== this.hostKey || !link || message.to !== this.epoch) return;
    if (message.kind === 'relay') {
      this.requestRelay(link, message.from);
    } else if (message.kind === 'offer' && message.sdp) {
      if (link.remote === message.from) {
        if (link.connection) await this.addCandidates(link, link.connection, message);
        return;
      }
      link.remote = message.from;
      link.relayEpoch = '';
      link.relayActive = false;
      const pc = this.makeConnection(link);
      pc.ondatachannel = ({ channel }) => {
        if (link.connection === pc && channel.label === 'match') this.bindChannel(link, channel);
        else channel.close();
      };
      await pc.setRemoteDescription({ type: 'offer', sdp: message.sdp });
      await this.addCandidates(link, pc, message);
      await this.sendDescription(link, pc, 'answer', this.epoch, message.from);
    }
  }

  send(packet: object) {
    let data = '';
    let relayed = false;
    for (const link of this.links.values()) {
      if (link.relayActive) {
        relayed = true;
        continue;
      }
      const channel = link.channel;
      if (channel?.readyState !== 'open' || channel.bufferedAmount > maxPacket) continue;
      data ||= JSON.stringify(packet);
      if (data.length <= maxPacket) {
        try { channel.send(data); } catch { /* closed during delivery */ }
      }
    }
    if (relayed && this.relayOpen) {
      const epoch = this.launch.host ? this.hostRelayEpoch : this.links.get(this.hostKey)?.relayEpoch;
      // One relay packet reaches every relayed guest (they all read the host lane).
      if (epoch) this.port.postMessage({ type: 'relay-packet', envelope: { epoch, packet } });
    }
  }

  close(leave = false) {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timeout);
    clearTimeout(this.relayTimer);
    if (leave) this.port.postMessage({ type: 'exit' });
    for (const link of this.links.values()) {
      clearTimeout(link.fallbackTimer);
      link.connection?.close();
    }
    this.port.close();
  }
}
