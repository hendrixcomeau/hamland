import { decode, encode, type NetMessage } from './protocol';
import { SignalingClient } from './SignalingClient';
import { Listeners, type SendOptions, type Transport } from './Transport';

/**
 * P2P full-mesh transport over WebRTC data channels.  *** STUB — NOT ENABLED ***
 *
 * Planned flow (see docs/MULTIPLAYER.md):
 *  1. Connect to the signaling WebSocket with ?room=<id>, send {action:'join'}.
 *  2. Receive `welcome` with existing peers. The *newcomer* creates an
 *     RTCPeerConnection + data channels to each existing peer and sends an offer.
 *     (Rule: whoever joins later initiates, so there is never offer glare.)
 *  3. Existing peers answer; ICE candidates trickle through signaling.
 *  4. Two channels per peer:
 *       'state'  — unordered, maxRetransmits:0 (snapshots, ~15Hz)
 *       'events' — reliable, ordered (pickups, chat, world-sync)
 *  5. Once data channels open, signaling is only needed for new joins.
 *
 * Mesh is fine up to ~6–8 players. Beyond that, switch to a host-relay or SFU topology.
 */
export class WebRTCTransport implements Transport {
  private _localId = 'pending';
  private readonly signaling: SignalingClient;
  private readonly conns = new Map<string, PeerLink>();
  private readonly msgListeners = new Listeners<(from: string, msg: NetMessage) => void>();
  private readonly joinListeners = new Listeners<(peerId: string) => void>();
  private readonly leaveListeners = new Listeners<(peerId: string) => void>();

  constructor(signalingUrl: string, private readonly iceServers: RTCIceServer[]) {
    this.signaling = new SignalingClient(signalingUrl);
  }

  get localId(): string {
    return this._localId;
  }

  async connect(_roomId: string): Promise<void> {
    // TODO(multiplayer): remove this guard once the flow below is tested.
    throw new Error('WebRTC multiplayer is not implemented yet (v1 is single-player). See docs/MULTIPLAYER.md.');

    /* Intended implementation sketch:
    this.signaling.onSignal.add((from, data) => this.handleSignal(from, data));
    this.signaling.onPeerLeft.add((id) => this.dropPeer(id));
    this.signaling.onWelcome.add((selfId, peers) => {
      this._localId = selfId;
      for (const peerId of peers) this.createLink(peerId, true);
    });
    await this.signaling.connect(roomId);
    */
  }

  disconnect(): void {
    for (const id of [...this.conns.keys()]) this.dropPeer(id);
    this.signaling.close();
  }

  peers(): string[] {
    return [...this.conns.entries()].filter(([, l]) => l.events?.readyState === 'open').map(([id]) => id);
  }

  broadcast(msg: NetMessage, opts?: SendOptions): void {
    for (const id of this.conns.keys()) this.sendTo(id, msg, opts);
  }

  sendTo(peerId: string, msg: NetMessage, opts: SendOptions = {}): void {
    const link = this.conns.get(peerId);
    const ch = opts.reliable === false ? link?.state : link?.events;
    if (ch?.readyState === 'open') ch.send(encode(msg));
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

  // ---------- Sketch of the per-peer plumbing (unused until connect() is enabled) ----------

  protected createLink(peerId: string, initiator: boolean): PeerLink {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const link: PeerLink = { pc };
    this.conns.set(peerId, link);

    pc.onicecandidate = (e) => {
      if (e.candidate) this.signaling.signal(peerId, { kind: 'ice', candidate: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.dropPeer(peerId);
    };

    const wire = (ch: RTCDataChannel) => {
      if (ch.label === 'state') link.state = ch;
      else link.events = ch;
      ch.onmessage = (e) => {
        const msg = decode(e.data);
        if (msg) this.msgListeners.emit(peerId, msg);
      };
      if (ch.label === 'events') ch.onopen = () => this.joinListeners.emit(peerId);
    };

    if (initiator) {
      wire(pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }));
      wire(pc.createDataChannel('events', { ordered: true }));
      void pc
        .createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => this.signaling.signal(peerId, { kind: 'offer', sdp: pc.localDescription!.sdp }));
    } else {
      pc.ondatachannel = (e) => wire(e.channel);
    }
    return link;
  }

  protected async handleSignal(from: string, data: import('./SignalingClient').SignalData): Promise<void> {
    const link = this.conns.get(from) ?? this.createLink(from, false);
    if (data.kind === 'offer') {
      await link.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      this.signaling.signal(from, { kind: 'answer', sdp: answer.sdp! });
    } else if (data.kind === 'answer') {
      await link.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
    } else if (data.kind === 'ice') {
      await link.pc.addIceCandidate(data.candidate).catch(() => undefined);
    }
  }

  protected dropPeer(peerId: string): void {
    const link = this.conns.get(peerId);
    if (!link) return;
    link.pc.close();
    this.conns.delete(peerId);
    this.leaveListeners.emit(peerId);
  }
}

interface PeerLink {
  pc: RTCPeerConnection;
  state?: RTCDataChannel;
  events?: RTCDataChannel;
}
