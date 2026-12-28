import type { NetMessage } from './protocol';

export type Unsubscribe = () => void;

/**
 * Abstract message pipe between peers. The game never talks to WebRTC/WebSockets
 * directly — only to this interface — so swapping transports is a one-line change.
 *
 * Implementations:
 *  - LocalTransport  — single player, no peers (v1 default)
 *  - WebRTCTransport — P2P mesh over RTCDataChannels, signaled via AWS (stub)
 */
export interface Transport {
  readonly localId: string;
  connect(roomId: string): Promise<void>;
  disconnect(): void;
  peers(): string[];
  broadcast(msg: NetMessage, opts?: SendOptions): void;
  sendTo(peerId: string, msg: NetMessage, opts?: SendOptions): void;
  onMessage(handler: (from: string, msg: NetMessage) => void): Unsubscribe;
  onPeerJoin(handler: (peerId: string) => void): Unsubscribe;
  onPeerLeave(handler: (peerId: string) => void): Unsubscribe;
}

export interface SendOptions {
  /** Unreliable/unordered is preferred for high-rate state; reliable for events. */
  reliable?: boolean;
}

/** Tiny typed listener list used by transports and the network manager. */
export class Listeners<F extends (...args: never[]) => void> {
  private fns = new Set<F>();
  add(fn: F): Unsubscribe {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  emit(...args: Parameters<F>): void {
    for (const fn of this.fns) fn(...args);
  }
  clear(): void {
    this.fns.clear();
  }
}

export function randomId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}
