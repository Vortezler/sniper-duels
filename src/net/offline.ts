// Offline play against bots: this page is the host and the bots play the other slots inside
// the simulation, so nothing is sent anywhere.
import type { Member, Transport } from './transport';

export class OfflineTransport implements Transport {
  readonly host = true;
  readonly relayed = false;
  readonly offline = true;
  readonly self = 'me';
  readonly members: Member[] = [{ key: 'me', name: 'You' }];
  readonly connected = new Set<string>();
  readonly exitLabel = 'Main menu';
  onPacket?: (packet: unknown, from: string) => void;
  onOpen?: (key: string) => void;
  onStatus?: (message: string) => void;
  onEnd?: (message: string) => void;

  constructor(readonly exitUrl: string) {}

  start() {
    this.onStatus?.('');
  }

  send() {}

  close() {}
}
