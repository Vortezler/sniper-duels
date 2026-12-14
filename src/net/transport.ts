/**
 * What the game needs from a connection: one host, one guest, unreliable packets.
 * `hub.ts` (Game Hub, WebRTC with relay fallback) and `local.ts` (two tabs, dev only)
 * implement it.
 */
export interface Transport {
  readonly host: boolean;
  /** Host name first, guest second, as the hub sent them. */
  readonly names: [string, string];
  /** True while packets go through the Game Hub relay (lower send rates). */
  readonly relayed: boolean;
  send(packet: object): void;
  onPacket?: (packet: unknown) => void;
  /** Called when the other player connects, and again after a reconnect. */
  onOpen?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;
  /** `leave` also tells the hub to release the seat. */
  close(leave?: boolean): void;
  /** Where "Back to Game Hub" goes. */
  readonly exitUrl: string;
  /** Label for that link, if not "Back to Game Hub". */
  readonly exitLabel?: string;
  /** Offline play: the other seat is the bot. */
  readonly offline?: boolean;
}
