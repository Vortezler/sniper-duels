/**
 * What the game needs from a connection: one host and up to three guests, unreliable packets.
 * The host talks to every guest; guests talk only to the host. `hub.ts` (Game Hub, WebRTC
 * with relay fallback), `local.ts` (tabs on one machine, dev only) and `offline.ts` (bots
 * only) implement it.
 */
export interface Member {
  /** Opaque, stable for the whole match ('' for the host in offline play). */
  key: string;
  name: string;
}

/** People in one match at most (the host included). Bots come on top. */
export const MAX_PEOPLE = 4;

export interface Transport {
  readonly host: boolean;
  /** This page's own key in `members`. */
  readonly self: string;
  /** The people in the match, host first. Changes when someone leaves (see onRoster). */
  readonly members: Member[];
  /** Keys of guests the host can reach right now (host only). */
  readonly connected: ReadonlySet<string>;
  /** True while any packets go through the Game Hub relay (lower send rates). */
  readonly relayed: boolean;
  /** Host: to every connected guest. Guest: to the host. */
  send(packet: object): void;
  /** `from` is the sender's key (always the host's for a guest). */
  onPacket?: (packet: unknown, from: string) => void;
  /** Host: a guest connected (again). Guest: connected to the host (again). */
  onOpen?: (key: string) => void;
  /** Host: a guest's connection dropped (it may come back). */
  onDrop?: (key: string) => void;
  /** Someone left the match for good, or the member list changed. */
  onRoster?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;
  /** `leave` also tells the hub to release the seat. */
  close(leave?: boolean): void;
  /** Where "Back to Game Hub" goes. */
  readonly exitUrl: string;
  /** Label for that link, if not "Back to Game Hub". */
  readonly exitLabel?: string;
  /** Offline play: only bots. */
  readonly offline?: boolean;
}
