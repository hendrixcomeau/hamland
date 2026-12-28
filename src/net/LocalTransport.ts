import type { NetMessage } from './protocol';
import { Listeners, randomId, type Transport } from './Transport';

/** Single-player transport: no peers, messages go nowhere. */
export class LocalTransport implements Transport {
  readonly localId = `local-${randomId()}`;
  private readonly msgListeners = new Listeners<(from: string, msg: NetMessage) => void>();
  private readonly joinListeners = new Listeners<(peerId: string) => void>();
  private readonly leaveListeners = new Listeners<(peerId: string) => void>();

  async connect(): Promise<void> {}
  disconnect(): void {}
  peers(): string[] {
    return [];
  }
  broadcast(): void {}
  sendTo(): void {}
  onMessage(fn: (from: string, msg: NetMessage) => void) {
    return this.msgListeners.add(fn);
  }
  onPeerJoin(fn: (peerId: string) => void) {
    return this.joinListeners.add(fn);
  }
  onPeerLeave(fn: (peerId: string) => void) {
    return this.leaveListeners.add(fn);
  }
}
