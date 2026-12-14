// Offline play against the bot: this page is the host and the bot plays the other seat
// inside the simulation, so nothing is sent anywhere.
import type { Transport } from './transport';

export class OfflineTransport implements Transport {
  readonly host = true;
  readonly relayed = false;
  readonly offline = true;
  readonly names: [string, string] = ['You', 'Bot'];
  readonly exitLabel = 'Main menu';
  onPacket?: (packet: unknown) => void;
  onOpen?: () => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;

  constructor(readonly exitUrl: string) {}

  start() {
    this.onOpen?.();
  }

  send() {}

  close() {}
}
