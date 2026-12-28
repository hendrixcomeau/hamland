import { Listeners } from './Transport';

/**
 * Client for the AWS signaling service (infra/signaling.yaml):
 * API Gateway WebSocket → Lambda → DynamoDB.
 *
 * The server is a dumb relay — it only introduces peers and forwards WebRTC
 * offers/answers/ICE candidates. Game traffic never touches AWS; it flows
 * peer-to-peer over RTCDataChannels.
 *
 * Server → client messages (see the Lambda in infra/signaling.yaml):
 *   { type: 'welcome', you, peers[] }   after we send { action: 'join' }
 *   { type: 'peer-joined', id }
 *   { type: 'peer-left', id }
 *   { type: 'signal', from, data }
 *   { type: 'error', message }           e.g. room full
 *
 * STATUS: written against the Lambda contract but not yet exercised end-to-end.
 */
export type SignalData =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: RTCIceCandidateInit };

export class SignalingClient {
  private ws: WebSocket | null = null;
  selfId: string | null = null;

  readonly onWelcome = new Listeners<(selfId: string, peers: string[]) => void>();
  readonly onPeerJoined = new Listeners<(peerId: string) => void>();
  readonly onPeerLeft = new Listeners<(peerId: string) => void>();
  readonly onSignal = new Listeners<(from: string, data: SignalData) => void>();
  readonly onClose = new Listeners<() => void>();

  constructor(private readonly url: string) {}

  connect(roomId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${this.url}?room=${encodeURIComponent(roomId)}`);
      this.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ action: 'join' }));
      ws.onerror = () => reject(new Error('Signaling connection failed'));
      ws.onclose = () => this.onClose.emit();
      ws.onmessage = (ev) => {
        let msg: { type?: string; you?: string; peers?: string[]; id?: string; from?: string; data?: SignalData; message?: string };
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        switch (msg.type) {
          case 'welcome':
            this.selfId = msg.you ?? null;
            this.onWelcome.emit(msg.you!, msg.peers ?? []);
            resolve();
            break;
          case 'peer-joined':
            if (msg.id) this.onPeerJoined.emit(msg.id);
            break;
          case 'peer-left':
            if (msg.id) this.onPeerLeft.emit(msg.id);
            break;
          case 'signal':
            if (msg.from && msg.data) this.onSignal.emit(msg.from, msg.data);
            break;
          case 'error':
            reject(new Error(msg.message ?? 'Signaling error'));
            break;
        }
      };
    });
  }

  signal(to: string, data: SignalData): void {
    this.ws?.send(JSON.stringify({ action: 'signal', to, data }));
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
