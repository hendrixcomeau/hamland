import { joinRoom, type Room } from 'trystero';
import { APP_ID, MAX_PLAYERS, resolveIce } from './netConfig';
import { decode, encode, type NetMessage } from './protocol';
import { Listeners, type SendOptions, type Transport } from './Transport';

export type TransportError = { code: string; message: string; turnConfigured?: boolean };

/**
 * Peer-to-peer transport over Trystero: players find each other through public
 * Nostr relays (no server of ours), then talk directly over WebRTC data channels.
 * Two actions: 'r' for events and 'u' for the high-rate position snapshots.
 */
export class TrysteroTransport implements Transport {
  localId = '';
  private room: Room | null = null;
  private readonly peerSet = new Set<string>();
  private sendR: ((data: string, opts?: { target?: string | string[] }) => Promise<void>) | null = null;
  private sendU: ((data: string, opts?: { target?: string | string[] }) => Promise<void>) | null = null;
  private readonly msgListeners = new Listeners<(from: string, msg: NetMessage) => void>();
  private readonly joinListeners = new Listeners<(peerId: string) => void>();
  private readonly leaveListeners = new Listeners<(peerId: string) => void>();
  readonly onError = new Listeners<(e: TransportError) => void>();
  /** A peer started sending us audio (voice chat). */
  readonly onStream = new Listeners<(peerId: string, stream: MediaStream) => void>();

  async connect(roomId: string): Promise<void> {
    const ice = await resolveIce();
    const room = joinRoom({
      appId: APP_ID,
      // Each browser tab is its own player (no shared identity across tabs)
      identity: 'none',
      maxUsers: MAX_PLAYERS,
      ...(ice.turnConfig ? { turnConfig: ice.turnConfig } : {}),
      ...(ice.rtcConfig ? { rtcConfig: ice.rtcConfig } : {}),
    }, roomId);
    this.room = room;
    room.onError((e) => {
      const err = e as { code: string; message?: string; turnConfigured?: boolean };
      this.onError.emit({ code: err.code, message: err.message ?? err.code, turnConfigured: err.turnConfigured });
    });
    const r = room.makeAction<string>('r');
    const u = room.makeAction<string>('u');
    this.sendR = (d, o) => r.send(d, o);
    this.sendU = (d, o) => u.send(d, o);
    const recv = (raw: string, ctx: { peerId: string }) => {
      const msg = decode(raw);
      if (msg && this.peerSet.has(ctx.peerId)) this.msgListeners.emit(ctx.peerId, msg);
    };
    r.onMessage(recv);
    u.onMessage(recv);
    room.onPeerStream((stream, ctx) => {
      if (this.peerSet.has(ctx.peerId)) this.onStream.emit(ctx.peerId, stream);
    });
    room.onPeerJoin(({ peerId }) => {
      if (this.peerSet.has(peerId)) return;
      this.peerSet.add(peerId);
      this.joinListeners.emit(peerId);
    });
    room.onPeerLeave(({ peerId }) => {
      if (!this.peerSet.delete(peerId)) return;
      this.leaveListeners.emit(peerId);
    });
    const self = await room.getSelf();
    this.localId = self.peerId;
    // Wait (briefly) for the relays; peers keep arriving afterwards
    await Promise.race([room.ready, new Promise((res) => setTimeout(res, 8000))]);
  }

  disconnect(): void {
    const room = this.room;
    this.room = null;
    this.sendR = this.sendU = null;
    for (const id of [...this.peerSet]) {
      this.peerSet.delete(id);
      this.leaveListeners.emit(id);
    }
    void room?.leave().catch(() => undefined);
  }

  /** Voice chat: send our mic to one peer. */
  addStream(stream: MediaStream, peerId: string): void {
    if (!this.room || !this.peerSet.has(peerId)) return;
    void this.room.addStream(stream, { target: peerId }).catch((err) => console.warn('[net] voice: could not send audio:', err));
  }

  /** Voice chat: stop sending our mic to one peer. */
  removeStream(stream: MediaStream, peerId: string): void {
    if (!this.room || !this.peerSet.has(peerId)) return;
    try { this.room.removeStream(stream, { target: peerId }); } catch { /* peer already gone */ }
  }

  peers(): string[] {
    return [...this.peerSet];
  }

  broadcast(msg: NetMessage, opts?: SendOptions): void {
    if (!this.peerSet.size) return;
    const send = opts?.reliable === false ? this.sendU : this.sendR;
    void send?.(encode(msg)).catch(() => undefined);
  }

  sendTo(peerId: string, msg: NetMessage, opts?: SendOptions): void {
    if (!this.peerSet.has(peerId)) return;
    const send = opts?.reliable === false ? this.sendU : this.sendR;
    void send?.(encode(msg), { target: peerId }).catch(() => undefined);
  }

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
