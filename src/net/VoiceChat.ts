import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { NetworkManager } from './NetworkManager';
import { Listeners } from './Transport';

export type VoiceMode = 'ptt' | 'open';

interface PeerVoice {
  id: string;
  /** They said they're in voice chat. */
  on: boolean;
  stream: MediaStream | null;
  /** Chrome only plays a WebRTC stream through Web Audio while it's also attached to a (muted) media element. */
  el: HTMLAudioElement | null;
  src: MediaStreamAudioSourceNode | null;
  gain: GainNode | null;
  panner: PannerNode | null;
  analyser: AnalyserNode | null;
  /** Are we sending them our mic? */
  sending: boolean;
  level: number;
  speakingUntil: number;
}

const PREFS = 'hamster-sim/voice/v1';
/** Nearby mode: full volume within NEAR m, silent past FAR m. */
const NEAR = 5;
const FAR = 45;
const SPEAK_LEVEL = 0.025;

/**
 * Voice chat, in every multiplayer game (public and private). Audio goes directly player to
 * player over the same WebRTC connections as the game (no server).
 *
 * It just works: as soon as you're in a game you hear everyone, and the browser asks once for
 * your microphone; allow it and you're talking (open mic, no keys to hold). Block it and you
 * can still listen. The only things to do are mute people:
 * - Mute any player just for yourself (it sticks to their name, even if they rejoin).
 * - Mute everyone at once (0, or the button in the Multiplayer menu).
 * - (Optional) mute your own mic from the menu.
 * - Nearby (voices fade with distance and come from where that hamster is) or everyone.
 */
export class VoiceChat {
  /** You've joined voice chat (hearing others, and talking if the mic is allowed). */
  enabled = false;
  /** Always open mic now (no push-to-talk). Kept for the type. */
  readonly mode: VoiceMode = 'open';
  /** You muted your own mic (optional, from the menu). */
  micMuted = false;
  nearby = true;
  /** Mic permission was refused: listen only. */
  micDenied = false;
  /** Joining (waiting on the mic permission prompt). */
  busy = false;
  private mic: MediaStream | null = null;
  private micSrc: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private talkKey = false;
  private localLevel = 0;
  private localSpeakingUntil = 0;
  private readonly peers = new Map<string, PeerVoice>();
  private readonly muted = new Set<string>();
  /** Names you've muted (lower case), so a player you muted stays muted if they rejoin. */
  private readonly mutedNames = new Set<string>();
  /** Mute everyone at once. */
  muteAll = false;
  /** Join voice by itself when a multiplayer game starts (off once you leave voice chat). */
  auto = true;
  private readonly buf = new Float32Array(512);
  /** Something the menu shows changed (not fired for volume levels). */
  readonly onChange = new Listeners<() => void>();

  constructor(
    private readonly net: NetworkManager,
    private readonly headOf: (peerId: string) => THREE.Vector3 | null,
  ) {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) ?? '{}') as { mode?: string; nearby?: boolean; muteAll?: boolean; auto?: boolean; mutedNames?: unknown };
      if (typeof p.nearby === 'boolean') this.nearby = p.nearby;
      if (typeof p.muteAll === 'boolean') this.muteAll = p.muteAll;
      if (Array.isArray(p.mutedNames)) for (const n of p.mutedNames.slice(0, 200)) if (typeof n === 'string') this.mutedNames.add(n);
    } catch { /* defaults */ }

    net.onGame.add((from, m) => {
      if (m.type !== 'voice') return;
      const pv = this.peer(from);
      const on = !!m.on && this.net.voiceAllowed;
      if (pv.on === on) return;
      pv.on = on;
      this.syncPeer(from);
      this.onChange.emit();
    });
    net.onPeerStream.add((id, stream) => {
      const pv = this.peer(id);
      this.dropAudio(pv);
      pv.stream = stream;
      this.syncPeer(id);
    });
    net.onPeerJoined.add((p) => {
      // Tell newcomers we're in voice, so they can send us their mic if they join
      if (this.enabled) this.net.send({ type: 'voice', on: true }, p.id);
    });
    net.onPeerLeft.add((id) => {
      const pv = this.peers.get(id);
      if (pv) this.dropAudio(pv);
      this.peers.delete(id);
      this.muted.delete(id);
      this.onChange.emit();
    });
    // Joined a game: hop into voice (listening only); left the game: voice switches off
    net.onSession.add(() => {
      if (!this.net.voiceAllowed) {
        if (this.enabled || this.peers.size) this.leave(false);
        this.peers.clear();
      } else if (!this.enabled && !this.busy) { this.listen(); void this.startMic(); }
    });
  }

  /** Voice is possible right now (any multiplayer game). */
  get allowed(): boolean {
    return this.net.voiceAllowed;
  }

  /** Is your mic sending right now? */
  get transmitting(): boolean {
    return !!this.mic && this.enabled && !this.micMuted;
  }

  get speaking(): boolean {
    return this.transmitting && performance.now() < this.localSpeakingUntil;
  }

  /** Join voice chat listening only (no mic yet: that's asked for when you first talk). */
  listen(): void {
    if (this.enabled || !this.allowed) return;
    this.enabled = true;
    this.net.send({ type: 'voice', on: true });
    for (const id of this.peers.keys()) this.syncPeer(id);
    this.onChange.emit();
  }

  /** Do we have a mic yet? */
  get hasMic(): boolean {
    return !!this.mic;
  }

  /** Turn your mic on (asks the browser). Joins voice too if you weren't in it. */
  async startMic(): Promise<void> {
    if (this.mic || this.busy || !this.allowed) return;
    if (!this.enabled) { this.auto = true; this.savePrefs(); this.listen(); }
    this.busy = true;
    this.onChange.emit();
    this.micDenied = false;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (err) {
      console.warn('[voice] no microphone:', err);
      this.mic = null;
      this.micDenied = true;
    }
    this.busy = false;
    if (!this.allowed || !this.enabled) { this.stopMic(); this.onChange.emit(); return; }
    const vb = audio.voiceBus();
    if (this.mic && vb) {
      this.micSrc = vb.ctx.createMediaStreamSource(this.mic);
      this.micAnalyser = vb.ctx.createAnalyser();
      this.micAnalyser.fftSize = 512;
      this.micSrc.connect(this.micAnalyser);
    }
    this.applyTalk();
    for (const id of this.peers.keys()) this.syncPeer(id);
    this.onChange.emit();
  }

  /** Join voice chat: asks for the mic (needs a click). Without a mic you can still listen. */
  async join(): Promise<void> {
    this.auto = true;
    this.savePrefs();
    if (this.enabled && !this.mic) { await this.startMic(); return; }
    if (this.enabled || this.busy || !this.allowed) return;
    this.busy = true;
    this.onChange.emit();
    this.micDenied = false;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (err) {
      console.warn('[voice] no microphone:', err);
      this.mic = null;
      this.micDenied = true;
    }
    this.busy = false;
    // The game may have gone public while the permission prompt was up
    if (!this.allowed) { this.stopMic(); this.onChange.emit(); return; }
    this.enabled = true;
    this.applyTalk();
    const vb = audio.voiceBus();
    if (this.mic && vb) {
      this.micSrc = vb.ctx.createMediaStreamSource(this.mic);
      this.micAnalyser = vb.ctx.createAnalyser();
      this.micAnalyser.fftSize = 512;
      this.micSrc.connect(this.micAnalyser);
    }
    this.net.send({ type: 'voice', on: true });
    for (const id of this.peers.keys()) this.syncPeer(id);
    this.onChange.emit();
  }

  /** Leave voice chat and let go of the mic (by hand: it then stays off in later games too). */
  leave(announce = true): void {
    if (announce) { this.auto = false; this.savePrefs(); }
    const was = this.enabled;
    this.enabled = false;
    for (const [id, pv] of this.peers) {
      if (pv.sending && this.mic) this.net.sendStream(this.mic, id, false);
      pv.sending = false;
      this.dropAudio(pv);
    }
    this.stopMic();
    if (was && announce && this.net.inSession) this.net.send({ type: 'voice', on: false });
    this.onChange.emit();
  }

  /** Mute / unmute your own mic (optional). */
  setMicMuted(on: boolean): void {
    this.micMuted = on;
    this.applyTalk();
    this.onChange.emit();
  }

  setNearby(nearby: boolean): void {
    this.nearby = nearby;
    this.savePrefs();
    for (const pv of this.peers.values()) this.route(pv);
    this.onChange.emit();
  }

  /** Mute (or unmute) one player, just for you. It sticks to their name, even if they rejoin. */
  toggleMute(peerId: string): void {
    const name = this.nameKey(peerId);
    if (this.isMuted(peerId)) { this.muted.delete(peerId); if (name) this.mutedNames.delete(name); }
    else { this.muted.add(peerId); if (name) this.mutedNames.add(name); }
    this.savePrefs();
    const pv = this.peers.get(peerId);
    if (pv) this.route(pv);
    this.onChange.emit();
  }

  isMuted(peerId: string): boolean {
    const name = this.nameKey(peerId);
    return this.muted.has(peerId) || (!!name && this.mutedNames.has(name));
  }

  /** Mute everyone (or unmute everyone you haven't muted one by one). */
  setMuteAll(on: boolean): void {
    this.muteAll = on;
    this.savePrefs();
    for (const pv of this.peers.values()) this.route(pv);
    this.onChange.emit();
  }

  /** Is this player silent for you right now (muted, or everyone is)? */
  private silenced(peerId: string): boolean {
    return this.muteAll || this.isMuted(peerId);
  }

  private nameKey(peerId: string): string {
    return this.net.nameOf(peerId).trim().toLowerCase();
  }

  /** Has this player joined voice chat? */
  inVoice(peerId: string): boolean {
    return !!this.peers.get(peerId)?.on;
  }

  isSpeaking(peerId: string): boolean {
    const pv = this.peers.get(peerId);
    return !!pv && pv.on && !this.silenced(peerId) && performance.now() < pv.speakingUntil;
  }

  /** Every frame: push-to-talk, where voices come from, who's talking. */
  update(talkHeld: boolean): void {
    void talkHeld; // (no push-to-talk any more: the mic is just on)
    if (!this.enabled) return;
    const now = performance.now();
    if (this.micAnalyser && this.transmitting) {
      this.localLevel = this.levelOf(this.micAnalyser);
      if (this.localLevel > SPEAK_LEVEL) this.localSpeakingUntil = now + 250;
    }
    for (const [id, pv] of this.peers) {
      if (!pv.gain) continue;
      if (pv.analyser) {
        pv.level = this.levelOf(pv.analyser);
        if (pv.level > SPEAK_LEVEL) pv.speakingUntil = now + 250;
      }
      if (pv.panner) {
        const at = this.headOf(id);
        if (at) {
          const p = pv.panner;
          if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; }
          else p.setPosition(at.x, at.y, at.z);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------

  private peer(id: string): PeerVoice {
    let pv = this.peers.get(id);
    if (!pv) {
      pv = { id, on: false, stream: null, el: null, src: null, gain: null, panner: null, analyser: null, sending: false, level: 0, speakingUntil: 0 };
      this.peers.set(id, pv);
    }
    return pv;
  }

  /** Bring one peer in line: send them our mic if we're both in voice; play their audio if so. */
  private syncPeer(id: string): void {
    const pv = this.peer(id);
    const both = this.enabled && pv.on && this.allowed;
    const send = both && !!this.mic;
    if (send !== pv.sending && this.mic) {
      this.net.sendStream(this.mic, id, send);
      pv.sending = send;
    }
    if (both && pv.stream && !pv.gain) this.playPeer(pv);
    else if (!both) this.dropAudio(pv, true);
  }

  private playPeer(pv: PeerVoice): void {
    const vb = audio.voiceBus();
    const stream = pv.stream!;
    const el = new Audio();
    el.srcObject = stream;
    el.autoplay = true;
    if (!vb) {
      // No Web Audio yet: just play it plainly (no nearby fading)
      pv.el = el;
      el.muted = this.silenced(pv.id);
      void el.play().catch(() => {});
      return;
    }
    el.muted = true;
    void el.play().catch(() => {});
    pv.el = el;
    const { ctx } = vb;
    pv.src = ctx.createMediaStreamSource(stream);
    pv.gain = ctx.createGain();
    pv.analyser = ctx.createAnalyser();
    pv.analyser.fftSize = 512;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'linear';
    p.refDistance = NEAR;
    p.maxDistance = FAR;
    p.rolloffFactor = 1;
    pv.panner = p;
    pv.src.connect(pv.analyser);
    pv.src.connect(pv.gain);
    this.route(pv);
  }

  /** Nearby (through the panner) or everyone (straight out); muted players get 0. */
  private route(pv: PeerVoice): void {
    const vb = audio.voiceBus();
    if (!pv.gain || !pv.panner || !vb) {
      if (pv.el && !pv.gain) pv.el.muted = this.silenced(pv.id);
      return;
    }
    pv.gain.disconnect();
    pv.panner.disconnect();
    if (this.nearby) pv.gain.connect(pv.panner).connect(vb.bus);
    else pv.gain.connect(vb.bus);
    pv.gain.gain.value = this.silenced(pv.id) ? 0 : 1.4;
  }

  private dropAudio(pv: PeerVoice, keepStream = false): void {
    pv.src?.disconnect();
    pv.gain?.disconnect();
    pv.panner?.disconnect();
    pv.analyser?.disconnect();
    if (pv.el) { pv.el.pause(); pv.el.srcObject = null; }
    pv.src = pv.gain = pv.panner = pv.analyser = null;
    pv.el = null;
    pv.level = 0;
    pv.speakingUntil = 0;
    if (!keepStream) pv.stream = null;
  }

  private applyTalk(): void {
    const on = this.transmitting;
    for (const t of this.mic?.getAudioTracks() ?? []) t.enabled = on;
    this.onChange.emit();
  }

  private stopMic(): void {
    this.micSrc?.disconnect();
    this.micAnalyser?.disconnect();
    this.micSrc = this.micAnalyser = null;
    for (const t of this.mic?.getTracks() ?? []) t.stop();
    this.mic = null;
    this.localLevel = 0;
  }

  private levelOf(a: AnalyserNode): number {
    a.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    return Math.sqrt(sum / this.buf.length);
  }

  private savePrefs(): void {
    try { localStorage.setItem(PREFS, JSON.stringify({ nearby: this.nearby, muteAll: this.muteAll, mutedNames: [...this.mutedNames].slice(-200) })); } catch { /* ignore */ }
  }
}
