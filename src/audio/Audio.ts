import * as THREE from 'three';
import { makeImpulse } from './Reverb';
import { DanceMusic, SONGS } from './DanceMusic';

/**
 * Procedural sound: every effect is synthesised with WebAudio (oscillators,
 * filtered noise, envelopes), so there are no audio assets to load. Positional
 * sounds go through a PannerNode relative to the camera-mounted listener.
 *
 * Usage: `audio.play('seed', { at: pos })`, and `audio.update(...)` once per frame
 * for listener position + ambient loops.
 */
export type Sfx =
  | 'seed' | 'scatter' | 'pea' | 'bee' | 'mortar' | 'burr-drop' | 'burr-beep' | 'explosion'
  | 'slingshot' | 'straw' | 'squirt' | 'throw' | 'shatter'
  | 'hit-wood' | 'hit-stone' | 'hit-metal' | 'hit-soft' | 'hit-water' | 'hit-flesh' | 'can' | 'thud'
  | 'hitmarker' | 'kill'
  | 'step' | 'jump' | 'land' | 'bounce' | 'pickup' | 'gulp' | 'crunch' | 'dig' | 'drink' | 'sneeze' | 'squeak' | 'rat' | 'splash'
  | 'boost' | 'ball-hit' | 'ball-in' | 'ball-out' | 'equip' | 'crate' | 'chime' | 'click'
  | 'fizz' | 'wood-break' | 'loot-charge' | 'loot' | 'powerup' | 'shield' | 'heal' | 'banner' | 'rocket'
  | 'bark' | 'growl' | 'cannon' | 'horn'
  // Player actions & feedback
  | 'hurt' | 'ko' | 'revive' | 'teleport-out' | 'teleport-in' | 'flag' | 'upgrade' | 'reload' | 'dry-fire'
  | 'grapple-fire' | 'grapple-latch' | 'grapple-reel' | 'glider-open' | 'glider-close' | 'heartbeat'
  // Enemies & battle
  | 'alert' | 'whiz' | 'whistle' | 'fuse' | 'victory' | 'fanfare' | 'angel'
  // World one-shots
  | 'drip' | 'owl' | 'frog' | 'twinkle' | 'sonar'
  // Trophy weapons & the Dark Rat
  | 'sniper' | 'scope-in' | 'scope-out' | 'slowmo-in' | 'slowmo-out' | 'void-fire' | 'void-pull' | 'void-boom'
  | 'dark-charge' | 'dark-beam' | 'dark-bolt' | 'dark-blink' | 'dark-nova' | 'dark-laugh' | 'rift'
  // The Flickerman (Backrooms)
  | 'shriek' | 'bone-crack' | 'whisper' | 'stalk' | 'portal-open' | 'portal-close'
  // Explore the Backrooms
  | 'bell' | 'knock' | 'creak' | 'giggle' | 'gurgle' | 'caw' | 'static' | 'musicbox'
  // Dancing (emote wheel)
  | 'dance-stomp' | 'dance-clap';

/** What the hamster is standing on: picks the footstep/landing sound. */
export type FootSurface =
  | 'grass' | 'dirt' | 'sand' | 'stone' | 'wood' | 'leaf' | 'fungus' | 'metal' | 'plastic' | 'bedding' | 'water' | 'cloud' | 'tunnel';

/** Acoustic space the listener is in: drives reverb and ambience. */
export type AudioEnv = 'outdoor' | 'home' | 'cave' | 'heaven';

export interface PlayOpts { at?: THREE.Vector3; vol?: number; pitch?: number; /** Length for sustained one-shots (whistle, fuse). */ dur?: number }

/** Sounds loud enough to be heard late from afar (speed of sound) and to duck the mix. */
const BIG: Partial<Record<Sfx, number>> = { sniper: 0.2, 'void-boom': 0.5, 'dark-beam': 0.25, 'dark-nova': 0.35, explosion: 0.55, cannon: 0.45, horn: 0, rocket: 0.15, scatter: 0.1, mortar: 0.12 };

/** Evens out perceived loudness between footstep materials. */
const STEP_BALANCE: Record<FootSurface, number> = {
  grass: 1.4, dirt: 1, sand: 1.4, stone: 0.9, wood: 0.6, leaf: 1.8, fungus: 1, metal: 0.65, plastic: 1.2, bedding: 2.4, water: 1.2, cloud: 2.2, tunnel: 1.1,
};

export interface AudioFrame {
  camera: THREE.Camera; night: boolean; nearWater: number; ballRoll: number; charge: number; bees: number; inside: boolean;
  /** Listener's acoustic space. */
  env: AudioEnv;
  /** Player health 0..1 (low health muffles the mix and brings in a heartbeat). */
  health: number;
  /** Player speed through the air (falling, gliding, grappling): wind rush. */
  airSpeed: number;
  gliding: boolean;
  /** Grapple reel-in speed (m/s, 0 = not reeling). */
  reel: number;
  /** Game paused / in a menu: the world goes muffled and distant. */
  paused: boolean;
  /** Flying the stolen plane: engine running (0 = off) and its throttle 0..1. */
  engine?: number;
}

/** Min seconds between repeats of the same sound + max simultaneous voices. */
const LIMITS: Partial<Record<Sfx, [number, number]>> = {
  seed: [0.03, 6], 'dark-bolt': [0.05, 3], 'void-pull': [0.3, 2], squirt: [0.045, 3], 'hit-soft': [0.03, 5], 'hit-wood': [0.03, 5], 'hit-stone': [0.03, 5], 'hit-metal': [0.04, 4],
  'hit-flesh': [0.04, 4], 'hit-water': [0.04, 4], can: [0.05, 4], step: [0.06, 3], hitmarker: [0.03, 3], crunch: [0.1, 2], drink: [0.15, 2],
  thud: [0.05, 3], dig: [0.12, 2], hurt: [0.35, 1], straw: [0.05, 4], explosion: [0.05, 4], fizz: [0.08, 3], 'wood-break': [0.05, 3],
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  /** Non-positional UI/feedback bus (dry, never reverberated or ducked). */
  private ui!: GainNode;
  private ambDuck!: GainNode;
  private hpFilter!: BiquadFilterNode;
  private revSmall!: GainNode;
  private revLarge!: GainNode;
  private space: AudioEnv = 'outdoor';
  private duckLevel = 1;
  private beatT = 0;
  private reelT = 0;
  private dripT = 3;
  private nightCritterT = 8;
  private heavenT = 2;
  private noise!: AudioBuffer;
  private musicBus!: GainNode;
  private music: DanceMusic | null = null;
  private readonly last = new Map<Sfx, number>();
  private readonly voices = new Map<Sfx, number>();
  muted = localStorage.getItem('hamster-sim/muted') === '1';
  private readonly listenerPos = new THREE.Vector3();
  private voiceGain: GainNode | null = null;

  /**
   * For voice chat: the audio context and a bus straight to the speakers, so voices skip
   * the game's mute (N), reverb and ducking. Null until audio is unlocked by a click.
   */
  /** For instruments you play (the piano): the context and the music bus (so mute and volume apply). */
  instrumentBus(): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return null;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    return { ctx, bus: this.musicBus };
  }

  voiceBus(): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (!this.voiceGain || this.voiceGain.context !== ctx) {
      this.voiceGain = ctx.createGain();
      this.voiceGain.connect(ctx.destination);
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    return { ctx, bus: this.voiceGain };
  }

  // Loops
  private wind: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private water: { gain: GainNode } | null = null;
  private roll: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private charge: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private buzz: { osc: OscillatorNode; gain: GainNode; lfo: OscillatorNode } | null = null;
  private engine: { osc: OscillatorNode; osc2: OscillatorNode; lp: BiquadFilterNode; gain: GainNode } | null = null;
  private rush: { filter: BiquadFilterNode; gain: GainNode; whistle: BiquadFilterNode; wgain: GainNode } | null = null;
  /** Paragliding: canopy cloth fluttering + a soft, steady breeze through the lines (nothing like the roar of falling). */
  private glide: { gain: GainNode; cloth: BiquadFilterNode; lfo: OscillatorNode; lfoDepth: GainNode; breeze: BiquadFilterNode; hum: OscillatorNode; humGain: GainNode } | null = null;
  private glideLevel = 0;
  private leaves: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private cave: { gain: GainNode } | null = null;
  private room: { gain: GainNode } | null = null;
  private nextCritter = 2;
  private time = 0;

  private dreadLoop: { gain: GainNode; osc: OscillatorNode[]; ring: OscillatorNode; ringGain: GainNode } | null = null;

  /**
   * The Flickerman's presence: a low, sour drone and a thin ringing in your ears that
   * swell as it gets close (0 = silent). Cheap to call every frame.
   */
  setDread(k: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.dreadLoop) {
      if (k <= 0.001) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      const osc = [41, 43.6, 61.5].map((f) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(lp);
        o.start();
        return o;
      });
      lp.connect(gain).connect(this.master);
      const ringGain = ctx.createGain();
      ringGain.gain.value = 0;
      const ring = ctx.createOscillator();
      ring.frequency.value = 6200;
      ring.connect(ringGain).connect(this.master);
      ring.start();
      this.dreadLoop = { gain, osc, ring, ringGain };
    }
    const now = ctx.currentTime;
    const d = this.dreadLoop;
    d.gain.gain.setTargetAtTime(Math.min(1, k) * 0.22, now, 0.15);
    d.ringGain.gain.setTargetAtTime(Math.max(0, k - 0.55) * 0.02, now, 0.3);
    d.osc[1].frequency.setTargetAtTime(43.6 + k * 3, now, 0.2);
    if (k <= 0.001 && d.gain.gain.value < 0.002) {
      for (const o of d.osc) o.stop();
      d.ring.stop();
      d.gain.disconnect();
      d.ringGain.disconnect();
      this.dreadLoop = null;
    }
  }

  /** Create/resume the context. Must be called from a user gesture. */
  unlock(): void {
    // A closed context (device change, OS audio reset) can't be revived: start over
    if (this.ctx && (this.ctx.state as string) === 'closed') {
      this.ctx = null;
      this.buzz = null;
      this.engine = null;
    }
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      // Gentle limiter so stacked explosions don't clip
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      // Low health: everything goes muffled (master lowpass opens back up when healthy)
      this.hpFilter = ctx.createBiquadFilter();
      this.hpFilter.type = 'lowpass';
      this.hpFilter.frequency.value = 20000;
      this.hpFilter.Q.value = 0.5;
      this.master.connect(this.hpFilter).connect(comp).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.ui = ctx.createGain();
      this.ui.connect(comp);
      // Ambience ducks under big explosions
      this.ambDuck = ctx.createGain();
      this.ambDuck.connect(this.master);
      this.amb = ctx.createGain();
      this.amb.gain.value = 0.9;
      this.amb.connect(this.ambDuck);
      // Reverb: a small room and a big hall/cave, fed from the effects bus by the
      // current environment (outdoors gets a touch of slap, caves and heaven a lot)
      const small = ctx.createConvolver();
      small.buffer = makeImpulse(ctx, 0.7, 3.2, 0.55);
      const large = ctx.createConvolver();
      large.buffer = makeImpulse(ctx, 3.4, 2.2, 0.35);
      const largeTone = ctx.createBiquadFilter();
      largeTone.type = 'lowpass';
      largeTone.frequency.value = 5000;
      this.revSmall = ctx.createGain();
      this.revLarge = ctx.createGain();
      this.revSmall.gain.value = 0.12;
      this.revLarge.gain.value = 0.05;
      this.sfx.connect(this.revSmall).connect(small).connect(this.master);
      this.sfx.connect(this.revLarge).connect(large).connect(largeTone).connect(this.master);
      // Dance music: its own bus (with a little room) under the master volume, so mute works
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.6;
      this.musicBus.connect(this.master);
      this.musicBus.connect(this.revSmall);
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startLoops();
    }
    // 'suspended' (autoplay / tab hidden) or 'interrupted' (sleep, other app took audio)
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  /** Start the looping song for a dance (replaces any song already playing). */
  startDanceMusic(id: string): void {
    this.stopDanceMusic();
    const song = SONGS[id];
    if (!this.ctx || !song) return;
    this.music = new DanceMusic(this.ctx, this.musicBus, this.noise, song);
    this.music.start();
    this.amb.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.3);
  }

  stopDanceMusic(): void {
    if (!this.music) return;
    this.music.stop();
    this.music = null;
    if (this.ctx) this.amb.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.5);
  }

  /** Briefly pull the ambience down (0 = silent, 1 = untouched) so a big hit punches through. */
  duck(depth: number, hold = 0.3): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const lvl = Math.max(0.05, 1 - depth);
    if (lvl >= this.duckLevel) return;
    this.duckLevel = lvl;
    for (const g of [this.ambDuck.gain]) {
      g.cancelScheduledValues(t);
      g.setTargetAtTime(lvl, t, 0.015);
      g.setTargetAtTime(1, t + hold, 0.6);
    }
    setTimeout(() => (this.duckLevel = 1), (hold + 0.8) * 1000);
  }

  /** Short jingle for a big moment (camp cleared, boss down, knocked out). */
  stinger(kind: 'victory' | 'fanfare' | 'defeat' | 'danger'): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    if (kind === 'victory') this.play('victory');
    else if (kind === 'fanfare') this.play('fanfare');
    else if (kind === 'defeat') this.play('ko');
    else this.play('horn');
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('hamster-sim/muted', this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // ---------------------------------------------------------------------------
  // Building blocks
  // ---------------------------------------------------------------------------

  /**
   * Output node for one sound: a positional panner (plus air absorption: distant
   * sounds lose their highs) or the dry UI bus for non-positional feedback.
   */
  private out(at?: THREE.Vector3, ttl = 2): AudioNode {
    const ctx = this.ctx!;
    if (!at) return this.ui;
    const dist = at.distanceTo(this.listenerPos);
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.max(700, 20000 * Math.exp(-dist / 28));
    air.Q.value = 0.5;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 2.5;
    p.rolloffFactor = 1.1;
    p.maxDistance = 120;
    if (p.positionX) {
      p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
    } else p.setPosition(at.x, at.y, at.z);
    air.connect(p).connect(this.sfx);
    setTimeout(() => { air.disconnect(); p.disconnect(); }, ttl * 1000 + 400);
    return air;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private tone(dst: AudioNode, t: number, o: { type?: OscillatorType; f0: number; f1?: number; dur: number; vol: number; attack?: number; curve?: 'exp' | 'lin' }): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 !== undefined) {
      if (o.curve === 'lin') osc.frequency.linearRampToValueAtTime(o.f1, t + o.dur);
      else osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    }
    const g = ctx.createGain();
    this.env(g, t, o.vol, o.attack ?? 0.004, o.dur);
    osc.connect(g).connect(dst);
    osc.start(t);
    osc.stop(t + (o.attack ?? 0.004) + o.dur + 0.05);
  }

  private hiss(dst: AudioNode, t: number, o: { type?: BiquadFilterType; f0: number; f1?: number; q?: number; dur: number; vol: number; attack?: number }): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(10, o.f1), t + o.dur);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    this.env(g, t, o.vol, o.attack ?? 0.003, o.dur);
    src.connect(f).connect(g).connect(dst);
    src.start(t, Math.random() * 1.5);
    src.stop(t + (o.attack ?? 0.003) + o.dur + 0.05);
  }

  /** Inharmonic bell/metal partials. */
  private ring(dst: AudioNode, t: number, base: number, ratios: number[], dur: number, vol: number): void {
    ratios.forEach((r, i) => this.tone(dst, t, { type: 'sine', f0: base * r, f1: base * r * 0.995, dur: dur * (1 - i * 0.12), vol: vol / (1 + i * 0.7), attack: 0.002 }));
  }

  // ---------------------------------------------------------------------------
  // Recipes
  // ---------------------------------------------------------------------------

  play(name: Sfx, opts: PlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    if (opts.at && opts.at.distanceTo(this.listenerPos) > 110) return;
    const now = ctx.currentTime;
    const lim = LIMITS[name];
    if (lim) {
      if (now - (this.last.get(name) ?? -1) < lim[0]) return;
      if ((this.voices.get(name) ?? 0) >= lim[1]) return;
    }
    this.last.set(name, now);
    this.voices.set(name, (this.voices.get(name) ?? 0) + 1);
    setTimeout(() => this.voices.set(name, Math.max(0, (this.voices.get(name) ?? 1) - 1)), 250);

    const v = opts.vol ?? 1;
    const k = (opts.pitch ?? 1) * (0.96 + Math.random() * 0.08);
    let t = now + 0.005;
    const big = BIG[name];
    if (big !== undefined && opts.at) {
      const d = opts.at.distanceTo(this.listenerPos);
      // Light beats sound: far blasts arrive a beat late (capped so it still feels responsive)
      t += Math.min(0.25, d / 343);
      if (big > 0 && d < 40) this.duck(big * (1 - d / 40) * Math.min(1.2, v), name === 'explosion' || name === 'cannon' ? 0.35 : 0.1);
    }
    const o = this.out(opts.at, name === 'explosion' || name === 'cannon' ? 3.5 : (opts.dur ?? 0) + 1.8);
    switch (name) {
      // --- Ball weapons ---
      case 'seed':
        this.tone(o, t, { type: 'square', f0: 1100 * k, f1: 320 * k, dur: 0.06, vol: 0.07 * v });
        this.hiss(o, t, { type: 'highpass', f0: 3000, dur: 0.035, vol: 0.12 * v });
        this.tone(o, t, { f0: 160 * k, f1: 60, dur: 0.06, vol: 0.18 * v });
        break;
      case 'scatter':
        this.hiss(o, t, { type: 'lowpass', f0: 3000, f1: 250, dur: 0.4, vol: 0.7 * v, q: 0.7 });
        this.tone(o, t, { f0: 130 * k, f1: 38, dur: 0.3, vol: 0.8 * v });
        this.hiss(o, t, { type: 'highpass', f0: 5000, dur: 0.04, vol: 0.4 * v });
        // shell clatter
        this.ring(o, t + 0.25, 2200 * k, [1, 1.47, 2.3], 0.08, 0.04 * v);
        break;
      case 'pea':
        this.tone(o, t, { type: 'sawtooth', f0: 3200 * k, f1: 180, dur: 0.28, vol: 0.12 * v });
        this.tone(o, t, { f0: 90, f1: 35, dur: 0.25, vol: 0.6 * v });
        this.hiss(o, t, { type: 'highpass', f0: 2500, f1: 800, dur: 0.2, vol: 0.25 * v });
        this.tone(o, t, { type: 'sine', f0: 1800 * k, f1: 1700, dur: 0.4, vol: 0.05 * v, attack: 0.01 });
        break;
      case 'dance-stomp':
        // Little paws stomping on the beat
        this.tone(o, t, { f0: 140 * k, f1: 50, dur: 0.12, vol: 0.35 * v, attack: 0.002 });
        this.hiss(o, t, { type: 'lowpass', f0: 600, dur: 0.05, vol: 0.12 * v });
        break;
      case 'dance-clap':
        // Tiny paw clap (two slightly offset slaps)
        this.hiss(o, t, { type: 'bandpass', f0: 1800 * k, dur: 0.03, vol: 0.3 * v, q: 1.5 });
        this.hiss(o, t + 0.012, { type: 'bandpass', f0: 1400 * k, dur: 0.05, vol: 0.22 * v, q: 1.2 });
        break;
      case 'sniper':
        // Supersonic crack, a heavy body, and a long rolling echo down the valley
        this.hiss(o, t, { type: 'highpass', f0: 4500, dur: 0.05, vol: 0.9 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1600 * k, f1: 500, dur: 0.16, vol: 0.6 * v, q: 0.8 });
        this.tone(o, t, { f0: 120 * k, f1: 36, dur: 0.45, vol: 0.9 * v, attack: 0.003 });
        this.hiss(o, t + 0.12, { type: 'lowpass', f0: 1200, f1: 120, dur: 1.4, vol: 0.32 * v, attack: 0.1 });
        this.hiss(o, t + 0.55, { type: 'lowpass', f0: 700, f1: 100, dur: 0.9, vol: 0.12 * v, attack: 0.1 });
        // Bolt cycling
        this.hiss(o, t + 0.42, { type: 'bandpass', f0: 2400, dur: 0.03, vol: 0.2 * v, q: 4 });
        this.hiss(o, t + 0.55, { type: 'bandpass', f0: 1800, dur: 0.035, vol: 0.22 * v, q: 4 });
        break;
      case 'scope-in':
        this.hiss(o, t, { type: 'bandpass', f0: 3000, dur: 0.03, vol: 0.18 * v, q: 5 });
        this.tone(o, t, { type: 'triangle', f0: 900 * k, f1: 1400 * k, dur: 0.12, vol: 0.04 * v });
        break;
      case 'scope-out':
        this.hiss(o, t, { type: 'bandpass', f0: 2200, dur: 0.03, vol: 0.15 * v, q: 5 });
        this.tone(o, t, { type: 'triangle', f0: 1300 * k, f1: 800 * k, dur: 0.1, vol: 0.035 * v });
        break;
      case 'slowmo-in':
        // Time thickens: a deep downward whoosh and a heartbeat thump
        this.hiss(o, t, { type: 'lowpass', f0: 4000, f1: 200, dur: 0.6, vol: 0.35 * v, attack: 0.05 });
        this.tone(o, t, { f0: 300, f1: 60, dur: 0.6, vol: 0.25 * v, attack: 0.02 });
        this.tone(o, t + 0.1, { f0: 55, f1: 40, dur: 0.25, vol: 0.4 * v });
        break;
      case 'slowmo-out':
        this.hiss(o, t, { type: 'lowpass', f0: 200, f1: 4000, dur: 0.35, vol: 0.25 * v, attack: 0.2 });
        this.tone(o, t, { f0: 80, f1: 320, dur: 0.35, vol: 0.15 * v, attack: 0.15 });
        break;
      case 'void-fire':
        this.tone(o, t, { type: 'sawtooth', f0: 90 * k, f1: 45, dur: 0.6, vol: 0.18 * v, attack: 0.02 });
        this.tone(o, t, { f0: 600 * k, f1: 150, dur: 0.4, vol: 0.12 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 400, f1: 1800, dur: 0.4, vol: 0.2 * v, q: 3 });
        break;
      case 'void-pull':
        // Everything getting sucked inward
        this.hiss(o, t, { type: 'bandpass', f0: 3000, f1: 150, dur: (opts.dur ?? 1.2), vol: 0.5 * v, q: 2, attack: 0.3 });
        this.tone(o, t, { type: 'sawtooth', f0: 70, f1: 30, dur: (opts.dur ?? 1.2), vol: 0.14 * v, attack: 0.3 });
        this.tone(o, t, { type: 'sine', f0: 1200, f1: 200, dur: (opts.dur ?? 1.2), vol: 0.05 * v, attack: 0.3 });
        break;
      case 'void-boom':
        this.tone(o, t, { f0: 40, f1: 25, dur: 0.12, vol: 0.4 * v });
        this.hiss(o, t + 0.08, { type: 'lowpass', f0: 3000, f1: 60, dur: 1.6, vol: 1.0 * v, attack: 0.005 });
        this.tone(o, t + 0.08, { f0: 70 * k, f1: 22, dur: 1.2, vol: 1.0 * v });
        this.ring(o, t + 0.1, 330 * k, [1, 1.19, 1.5, 2.37], 1.6, 0.06 * v);
        break;
      case 'dark-charge':
        this.hiss(o, t, { type: 'bandpass', f0: 200, f1: 2600, dur: (opts.dur ?? 1), vol: 0.35 * v, q: 4, attack: (opts.dur ?? 1) * 0.8 });
        this.tone(o, t, { type: 'sawtooth', f0: 55, f1: 110, dur: (opts.dur ?? 1), vol: 0.12 * v, attack: (opts.dur ?? 1) * 0.6 });
        this.tone(o, t, { type: 'sine', f0: 400 * k, f1: 1600 * k, dur: (opts.dur ?? 1), vol: 0.05 * v, attack: (opts.dur ?? 1) * 0.7 });
        break;
      case 'dark-beam':
        // A tearing, roaring beam of darkness
        this.tone(o, t, { type: 'sawtooth', f0: 62 * k, f1: 48 * k, dur: (opts.dur ?? 0.7), vol: 0.35 * v, attack: 0.01 });
        this.tone(o, t, { type: 'square', f0: 93 * k, f1: 70 * k, dur: (opts.dur ?? 0.7), vol: 0.12 * v, attack: 0.01 });
        this.hiss(o, t, { type: 'bandpass', f0: 900, f1: 400, dur: (opts.dur ?? 0.7), vol: 0.7 * v, q: 0.8, attack: 0.01 });
        this.hiss(o, t, { type: 'highpass', f0: 4000, dur: 0.08, vol: 0.6 * v });
        break;
      case 'dark-bolt':
        this.tone(o, t, { type: 'triangle', f0: 1400 * k, f1: 300, dur: 0.25, vol: 0.08 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1200, f1: 400, dur: 0.2, vol: 0.18 * v, q: 3 });
        break;
      case 'dark-blink':
        this.hiss(o, t, { type: 'bandpass', f0: 5000, f1: 200, dur: 0.35, vol: 0.4 * v, q: 2 });
        this.tone(o, t, { f0: 900 * k, f1: 80, dur: 0.35, vol: 0.12 * v });
        break;
      case 'dark-nova':
        this.tone(o, t, { f0: 50, f1: 28, dur: 0.9, vol: 0.9 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 2500, f1: 100, dur: 1.1, vol: 0.8 * v });
        this.ring(o, t, 220 * k, [1, 1.33, 1.78], 1.2, 0.07 * v);
        break;
      case 'dark-laugh':
        // A low, echoing cackle
        for (let i = 0; i < 5; i++) this.chirp(o, t + i * 0.16, [[0, 240 - i * 12], [0.06, 300 - i * 12], [0.13, 200 - i * 10]], 0.1 * v, k * 0.8, 6);
        this.hiss(o, t, { type: 'lowpass', f0: 500, dur: 0.9, vol: 0.12 * v, attack: 0.1 });
        break;
      case 'shriek':
        // Jump scare: a dissonant tearing screech that swoops up, over a noise burst
        for (const [f, d] of [[620, 0], [655, 0.004], [930, 0.01], [1310, 0.006]] as const) {
          this.tone(o, t + d, { type: 'sawtooth', f0: f * 0.6 * k, f1: f * 1.6 * k, dur: 0.9, vol: 0.09 * v, attack: 0.01 });
        }
        this.hiss(o, t, { type: 'bandpass', f0: 2500, f1: 5000, dur: 0.9, vol: 0.7 * v, q: 1.5, attack: 0.005 });
        this.tone(o, t, { f0: 70, f1: 30, dur: 0.6, vol: 0.9 * v });
        break;
      case 'bone-crack':
        // Joints cracking as it twitches
        for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) {
          const ti = t + i * (0.03 + Math.random() * 0.05);
          this.hiss(o, ti, { type: 'highpass', f0: 1800 + Math.random() * 2500, dur: 0.018, vol: 0.5 * v });
          this.tone(o, ti, { type: 'square', f0: 300 * k, f1: 90, dur: 0.02, vol: 0.06 * v });
        }
        break;
      case 'whisper':
        // Breathy, wordless whispering
        for (let i = 0; i < 6; i++) {
          const ti = t + i * 0.13 + Math.random() * 0.05;
          this.hiss(o, ti, { type: 'bandpass', f0: (1800 + Math.random() * 2200) * k, f1: 900 + Math.random() * 900, dur: 0.1 + Math.random() * 0.12, vol: 0.18 * v, q: 6, attack: 0.03 });
        }
        break;
      case 'portal-open':
        // A wall tearing open: a deep rising whoomp, a ripping hiss and a sour, wobbling ring
        this.tone(o, t, { f0: 45 * k, f1: 110, dur: 0.6, vol: 0.7 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 300, f1: 3200, dur: 0.55, vol: 0.45 * v, q: 3 });
        this.tone(o, t + 0.05, { type: 'sawtooth', f0: 70 * k, f1: 52, dur: 1.1, vol: 0.12 * v, attack: 0.15 });
        this.ring(o, t + 0.1, 311 * k, [1, 1.06, 1.49], 1.0, 0.05 * v);
        break;
      case 'portal-close':
        this.tone(o, t, { f0: 160 * k, f1: 40, dur: 0.3, vol: 0.5 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 2500, f1: 120, dur: 0.3, vol: 0.3 * v });
        break;
      case 'bell':
        // An old school bell: a harsh, rattling clang that goes on too long
        for (let i = 0; i < 26; i++) {
          const ti = t + i * 0.055;
          this.ring(o, ti, 1180 * k, [1, 2.76, 5.4], 0.12, 0.05 * v);
          this.hiss(o, ti, { type: 'highpass', f0: 3000, dur: 0.02, vol: 0.12 * v });
        }
        break;
      case 'knock':
        // Knock… knock… knock (on wood)
        for (let i = 0; i < 3; i++) {
          const ti = t + i * 0.32 + Math.random() * 0.03;
          this.tone(o, ti, { f0: 190 * k, f1: 90, dur: 0.09, vol: 0.8 * v });
          this.hiss(o, ti, { type: 'bandpass', f0: 900, dur: 0.05, vol: 0.4 * v, q: 2 });
        }
        break;
      case 'creak':
        // A slow door creak: a scraping, wavering squeal
        for (let i = 0; i < 9; i++) {
          const ti = t + i * 0.09;
          this.tone(o, ti, { type: 'sawtooth', f0: (420 + Math.sin(i) * 90) * k, f1: (380 + Math.cos(i) * 120) * k, dur: 0.12, vol: 0.05 * v });
        }
        this.hiss(o, t, { type: 'bandpass', f0: 1200, f1: 700, dur: 0.85, vol: 0.12 * v, q: 8 });
        break;
      case 'giggle':
        // A child-like giggle, pitched slightly wrong
        for (let i = 0; i < 6; i++) {
          const ti = t + i * 0.11;
          const f = (900 - i * 40 + Math.random() * 60) * k;
          this.tone(o, ti, { type: 'triangle', f0: f * 1.15, f1: f * 0.8, dur: 0.08, vol: 0.13 * v, attack: 0.01 });
          this.hiss(o, ti, { type: 'bandpass', f0: f * 2, dur: 0.06, vol: 0.08 * v, q: 4 });
        }
        break;
      case 'gurgle':
        // Something drowning: bubbling, choking, under water
        for (let i = 0; i < 10; i++) {
          const ti = t + i * 0.07 + Math.random() * 0.04;
          this.tone(o, ti, { f0: (120 + Math.random() * 160) * k, f1: 60 + Math.random() * 60, dur: 0.07, vol: 0.32 * v });
        }
        this.hiss(o, t, { type: 'lowpass', f0: 500, f1: 200, dur: 0.8, vol: 0.25 * v });
        break;
      case 'caw':
        // A crow: two or three harsh, rasping caws
        for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
          const ti = t + i * 0.28;
          this.tone(o, ti, { type: 'sawtooth', f0: 820 * k, f1: 560 * k, dur: 0.2, vol: 0.09 * v, attack: 0.01 });
          this.hiss(o, ti, { type: 'bandpass', f0: 1500 * k, f1: 1100, dur: 0.2, vol: 0.3 * v, q: 3 });
        }
        break;
      case 'static':
        // An old TV snapping on: a burst of white noise with a high whine under it
        this.hiss(o, t, { type: 'highpass', f0: 900, dur: 0.9, vol: 0.55 * v, attack: 0.005 });
        this.tone(o, t, { type: 'sine', f0: 15600 * Math.min(1, k), dur: 0.9, vol: 0.02 * v });
        this.tone(o, t, { type: 'square', f0: 60 * k, dur: 0.5, vol: 0.05 * v });
        break;
      case 'musicbox': {
        // A wind-up music box, slowing down and slightly out of tune
        const notes = [0, 4, 7, 12, 11, 7, 4, 2];
        notes.forEach((n, i) => this.ring(o, t + i * (0.22 + i * 0.02), 1046 * k * Math.pow(2, n / 12) * (1 + (Math.random() - 0.5) * 0.02), [1, 3.9, 8.1], 0.6, 0.04 * v));
        break;
      }
      case 'stalk':
        // A heavy, slow footstep somewhere nearby
        this.tone(o, t, { f0: 85 * k, f1: 38, dur: 0.22, vol: 0.55 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 600, f1: 150, dur: 0.18, vol: 0.35 * v });
        break;
      case 'rift':
        this.hiss(o, t, { type: 'bandpass', f0: 150, f1: 900, dur: 2.2, vol: 0.5 * v, q: 3, attack: 0.5 });
        this.tone(o, t, { type: 'sawtooth', f0: 40, f1: 55, dur: 2.2, vol: 0.18 * v, attack: 0.6 });
        this.ring(o, t + 0.3, 196 * k, [1, 1.5, 2.25, 3.1], 2.2, 0.05 * v);
        break;
      case 'bee':
        for (let i = 0; i < 3; i++) this.buzzBlip(o, t + i * 0.06, 190 + i * 30, 0.35, 0.08 * v);
        this.hiss(o, t, { type: 'bandpass', f0: 600, f1: 1800, dur: 0.15, vol: 0.12 * v });
        break;
      case 'mortar':
        this.tone(o, t, { f0: 110 * k, f1: 40, dur: 0.3, vol: 0.9 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 900, f1: 120, dur: 0.25, vol: 0.4 * v });
        this.hiss(o, t + 0.02, { type: 'bandpass', f0: 500, f1: 2500, dur: 0.5, vol: 0.08 * v, q: 2 }); // whistle-off
        break;
      case 'burr-drop':
        this.tone(o, t, { f0: 240 * k, f1: 90, dur: 0.08, vol: 0.35 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 1200, dur: 0.06, vol: 0.2 * v });
        this.tone(o, t + 0.9, { type: 'square', f0: 1760, dur: 0.05, vol: 0.05 * v }); // armed
        this.tone(o, t + 1.0, { type: 'square', f0: 2350, dur: 0.06, vol: 0.05 * v });
        break;
      case 'burr-beep':
        for (let i = 0; i < 4; i++) this.tone(o, t + i * 0.08, { type: 'square', f0: 2600, dur: 0.035, vol: 0.08 * v });
        break;
      case 'explosion':
        // Layered: transient crack, body, sub thump, rolling tail, then debris raining down
        this.hiss(o, t, { type: 'highpass', f0: 3500, dur: 0.06, vol: 0.6 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1300 * k, f1: 400, dur: 0.18, vol: 0.5 * v, q: 0.9 });
        this.hiss(o, t, { type: 'lowpass', f0: 4000, f1: 70, dur: 1.8, vol: 1.1 * v, q: 0.5, attack: 0.005 });
        this.tone(o, t, { f0: 85 * k, f1: 24, dur: 1.1, vol: 1.0 * v, attack: 0.004 });
        this.tone(o, t, { f0: 48, f1: 30, dur: 0.5, vol: 0.7 * v, attack: 0.01 }); // sub
        this.hiss(o, t + 0.25, { type: 'lowpass', f0: 380, f1: 90, dur: 1.6, vol: 0.35 * v, attack: 0.3 }); // rumble tail
        for (let i = 0; i < 10; i++) this.hiss(o, t + 0.15 + Math.random() * 0.9, { type: 'bandpass', f0: 1200 + Math.random() * 3500, dur: 0.02 + Math.random() * 0.03, vol: 0.1 * v, q: 3 }); // debris
        for (let i = 0; i < 4; i++) this.tone(o, t + 0.4 + Math.random() * 0.8, { f0: 160 + Math.random() * 120, f1: 80, dur: 0.06, vol: 0.12 * v }); // chunks thudding down
        break;
      // --- On-foot weapons ---
      case 'slingshot':
        this.tone(o, t, { type: 'triangle', f0: 420 * k, f1: 160 * k, dur: 0.22, vol: 0.18 * v });
        this.tone(o, t, { type: 'sine', f0: 210 * k, f1: 140, dur: 0.3, vol: 0.12 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 2200, f1: 500, dur: 0.12, vol: 0.18 * v, q: 1.5 });
        break;
      case 'straw':
        this.hiss(o, t, { type: 'bandpass', f0: 1000 * k, f1: 500, dur: 0.07, vol: 0.4 * v, q: 2, attack: 0.008 });
        this.tone(o, t, { f0: 420 * k, f1: 180, dur: 0.05, vol: 0.15 * v });
        break;
      case 'squirt':
        this.hiss(o, t, { type: 'highpass', f0: 2600 * k, dur: 0.07, vol: 0.12 * v, attack: 0.01 });
        this.hiss(o, t, { type: 'bandpass', f0: 5200, dur: 0.05, vol: 0.06 * v, q: 3 });
        break;
      case 'throw':
        this.hiss(o, t, { type: 'bandpass', f0: 380, f1: 1600, dur: 0.22, vol: 0.28 * v, q: 1.2, attack: 0.03 });
        break;
      case 'shatter':
        this.hiss(o, t, { type: 'highpass', f0: 3000, dur: 0.25, vol: 0.5 * v });
        for (let i = 0; i < 10; i++) this.tone(o, t + Math.random() * 0.12, { f0: 2500 + Math.random() * 4500, dur: 0.08 + Math.random() * 0.25, vol: 0.06 * v, attack: 0.001 });
        break;
      // --- Impacts ---
      case 'hit-wood':
        this.tone(o, t, { f0: 520 * k, f1: 300, dur: 0.07, vol: 0.25 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1400 * k, dur: 0.04, vol: 0.25 * v, q: 4 });
        break;
      case 'hit-stone':
        this.hiss(o, t, { type: 'highpass', f0: 3800, dur: 0.03, vol: 0.3 * v });
        this.tone(o, t, { type: 'square', f0: 2400 * k, f1: 1800, dur: 0.02, vol: 0.05 * v });
        if (Math.random() < 0.3) this.tone(o, t + 0.01, { f0: 3500 * k, f1: 1400, dur: 0.12, vol: 0.04 * v }); // ricochet
        break;
      case 'hit-metal':
        this.ring(o, t, 880 * k, [1, 2.76, 5.4, 8.9], 0.35, 0.12 * v);
        this.hiss(o, t, { type: 'highpass', f0: 4000, dur: 0.02, vol: 0.2 * v });
        break;
      case 'can':
        this.ring(o, t, 620 * k, [1, 1.58, 2.91, 4.12], 0.5, 0.16 * v);
        this.hiss(o, t, { type: 'bandpass', f0: 3000, dur: 0.03, vol: 0.25 * v, q: 2 });
        break;
      case 'hit-soft':
        this.hiss(o, t, { type: 'lowpass', f0: 1100 * k, dur: 0.06, vol: 0.2 * v });
        break;
      case 'hit-water':
        this.hiss(o, t, { type: 'bandpass', f0: 700, f1: 2400, dur: 0.14, vol: 0.25 * v, q: 1.5 });
        this.tone(o, t, { f0: 500 * k, f1: 1300 * k, dur: 0.07, vol: 0.07 * v });
        break;
      case 'hit-flesh':
        this.tone(o, t, { f0: 170 * k, f1: 70, dur: 0.1, vol: 0.4 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 800, dur: 0.06, vol: 0.25 * v });
        break;
      case 'thud':
        this.tone(o, t, { f0: 120 * k, f1: 55, dur: 0.12, vol: 0.45 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 700, dur: 0.08, vol: 0.25 * v, q: 1 });
        break;
      case 'hitmarker':
        this.tone(o, t, { type: 'triangle', f0: 1700, dur: 0.04, vol: 0.09 * v });
        break;
      case 'kill':
        this.tone(o, t, { type: 'triangle', f0: 1200, dur: 0.06, vol: 0.12 * v });
        this.tone(o, t + 0.07, { type: 'triangle', f0: 1800, dur: 0.12, vol: 0.12 * v });
        break;
      // --- Hamster ---
      case 'step':
        this.hiss(o, t, { type: 'bandpass', f0: 1800 * k, dur: 0.035, vol: 0.06 * v, q: 0.8 });
        break;
      case 'jump':
        this.tone(o, t, { f0: 520 * k, f1: 900 * k, dur: 0.08, vol: 0.06 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1500, dur: 0.05, vol: 0.05 * v });
        break;
      case 'land':
        this.hiss(o, t, { type: 'lowpass', f0: 600, dur: 0.06, vol: 0.22 * v });
        this.tone(o, t, { f0: 110, f1: 60, dur: 0.06, vol: 0.15 * v });
        break;
      case 'bounce':
        this.tone(o, t, { f0: 140 * k, f1: 620 * k, dur: 0.28, vol: 0.3 * v, curve: 'exp' });
        this.hiss(o, t, { type: 'lowpass', f0: 500, dur: 0.15, vol: 0.2 * v });
        break;
      case 'pickup':
        this.tone(o, t, { type: 'sine', f0: 880 * k, f1: 1320 * k, dur: 0.07, vol: 0.1 * v });
        this.tone(o, t + 0.06, { type: 'sine', f0: 1760 * k, dur: 0.1, vol: 0.07 * v });
        break;
      case 'gulp':
        this.tone(o, t, { f0: 340 * k, f1: 140, dur: 0.1, vol: 0.18 * v });
        break;
      case 'crunch':
        for (let i = 0; i < 3; i++) this.hiss(o, t + i * 0.045 + Math.random() * 0.02, { type: 'bandpass', f0: 2200 + Math.random() * 1500, dur: 0.025, vol: 0.14 * v, q: 2 });
        break;
      case 'dig':
        this.hiss(o, t, { type: 'bandpass', f0: 650 * k, f1: 400, dur: 0.14, vol: 0.2 * v, q: 1.2, attack: 0.02 });
        break;
      case 'drink':
        this.tone(o, t, { f0: 900 * k, f1: 1300 * k, dur: 0.04, vol: 0.05 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1400, dur: 0.04, vol: 0.06 * v, q: 3 });
        break;
      case 'sneeze':
        this.hiss(o, t, { type: 'bandpass', f0: 1800 * k, f1: 2800, dur: 0.12, vol: 0.06 * v, q: 3, attack: 0.08 });
        this.hiss(o, t + 0.2, { type: 'highpass', f0: 2000, dur: 0.12, vol: 0.25 * v });
        this.tone(o, t + 0.2, { f0: 1400 * k, f1: 900, dur: 0.08, vol: 0.06 * v });
        break;
      case 'squeak': {
        const ctx2 = this.ctx!;
        const osc = ctx2.createOscillator();
        osc.frequency.setValueAtTime(2300 * k, t);
        osc.frequency.linearRampToValueAtTime(3200 * k, t + 0.05);
        osc.frequency.linearRampToValueAtTime(2500 * k, t + 0.13);
        const vib = ctx2.createOscillator();
        vib.frequency.value = 38;
        const vg = ctx2.createGain();
        vg.gain.value = 90;
        vib.connect(vg).connect(osc.frequency);
        const g = ctx2.createGain();
        this.env(g, t, 0.09 * v, 0.01, 0.13);
        osc.connect(g).connect(o);
        osc.start(t); vib.start(t);
        osc.stop(t + 0.2); vib.stop(t + 0.2);
        break;
      }
      case 'rat':
        this.tone(o, t, { type: 'sawtooth', f0: 1300 * k, f1: 1900 * k, dur: 0.08, vol: 0.06 * v, curve: 'lin' });
        this.tone(o, t + 0.08, { type: 'sawtooth', f0: 1900 * k, f1: 1100 * k, dur: 0.14, vol: 0.06 * v, curve: 'lin' });
        this.hiss(o, t, { type: 'bandpass', f0: 2500, dur: 0.2, vol: 0.05 * v, q: 4 });
        break;
      case 'splash':
        this.hiss(o, t, { type: 'bandpass', f0: 900, f1: 2500, dur: 0.25, vol: 0.3 * v, q: 0.8 });
        break;
      // --- Ball & UI ---
      case 'boost':
        this.hiss(o, t, { type: 'bandpass', f0: 300, f1: 2200, dur: 0.45, vol: 0.4 * v, q: 1.5, attack: 0.02 });
        this.tone(o, t, { type: 'sawtooth', f0: 120, f1: 380, dur: 0.35, vol: 0.06 * v });
        break;
      case 'ball-hit':
        this.tone(o, t, { f0: 140 * k, f1: 60, dur: 0.12, vol: 0.5 * v });
        this.ring(o, t, 1100 * k, [1, 2.4, 4.1], 0.12, 0.05 * v);
        break;
      case 'ball-in':
        this.tone(o, t, { f0: 300, f1: 900, dur: 0.25, vol: 0.12 * v });
        this.hiss(o, t + 0.22, { type: 'highpass', f0: 3000, dur: 0.03, vol: 0.2 * v });
        this.tone(o, t + 0.25, { type: 'triangle', f0: 1400, dur: 0.06, vol: 0.06 * v });
        break;
      case 'ball-out':
        this.tone(o, t, { f0: 800, f1: 260, dur: 0.22, vol: 0.12 * v });
        this.hiss(o, t, { type: 'highpass', f0: 3000, dur: 0.03, vol: 0.2 * v });
        break;
      case 'equip':
        this.hiss(o, t, { type: 'bandpass', f0: 3200, dur: 0.015, vol: 0.25 * v, q: 3 });
        this.hiss(o, t + 0.07, { type: 'bandpass', f0: 2400, dur: 0.02, vol: 0.3 * v, q: 3 });
        this.hiss(o, t + 0.02, { type: 'bandpass', f0: 500, dur: 0.06, vol: 0.06 * v, q: 6 }); // leather creak
        break;
      case 'crate':
        this.hiss(o, t, { type: 'bandpass', f0: 420, f1: 300, dur: 0.18, vol: 0.3 * v, q: 6, attack: 0.02 }); // creak
        this.tone(o, t + 0.15, { f0: 180, f1: 90, dur: 0.08, vol: 0.3 * v });
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(o, t + 0.2 + i * 0.06, { type: 'triangle', f0: f, dur: 0.18, vol: 0.06 * v }));
        break;
      case 'chime':
        [1047, 1319, 1568].forEach((f, i) => this.tone(o, t + i * 0.07, { type: 'sine', f0: f * k, dur: 0.4, vol: 0.06 * v }));
        break;
      case 'fizz':
        this.hiss(o, t, { type: 'highpass', f0: 3500 * k, dur: 0.35, vol: 0.18 * v, attack: 0.02 });
        for (let i = 0; i < 5; i++) this.tone(o, t + Math.random() * 0.3, { f0: 3000 + Math.random() * 3000, dur: 0.015, vol: 0.03 * v }); // bubbles popping
        break;
      case 'wood-break':
        this.hiss(o, t, { type: 'bandpass', f0: 900 * k, f1: 300, dur: 0.25, vol: 0.55 * v, q: 1.5 });
        this.tone(o, t, { f0: 180 * k, f1: 70, dur: 0.12, vol: 0.4 * v });
        for (let i = 0; i < 6; i++) this.hiss(o, t + 0.03 + Math.random() * 0.25, { type: 'bandpass', f0: 1200 + Math.random() * 1500, dur: 0.03, vol: 0.12 * v, q: 4 }); // splinters
        break;
      case 'loot-charge':
        // Rising shimmer while the box charges up
        this.tone(o, t, { type: 'triangle', f0: 300 * k, f1: 1200 * k, dur: 1.6, vol: 0.07 * v, attack: 0.1, curve: 'exp' });
        this.tone(o, t, { type: 'sine', f0: 600 * k, f1: 2400 * k, dur: 1.6, vol: 0.04 * v, attack: 0.1, curve: 'exp' });
        break;
      case 'loot': {
        // Fanfare scales with rarity tier (pitch = tier index 0..3)
        const tier = Math.round(opts.pitch ?? 0);
        const chord = [[523, 659, 784], [587, 740, 880, 1175], [523, 659, 784, 1047, 1319], [523, 659, 784, 1047, 1319, 1568, 2093]][tier] ?? [523, 659, 784];
        this.tone(o, t, { f0: 90, f1: 45, dur: 0.4, vol: 0.5 * v }); // pop
        this.hiss(o, t, { type: 'highpass', f0: 3000, dur: 0.3, vol: 0.25 * v });
        chord.forEach((f, i) => this.tone(o, t + 0.05 + i * 0.07, { type: 'triangle', f0: f, dur: 0.5 + tier * 0.25, vol: 0.07 * v }));
        if (tier >= 2) chord.forEach((f, i) => this.tone(o, t + 0.6 + i * 0.05, { type: 'sine', f0: f * 2, dur: 0.6, vol: 0.03 * v }));
        if (tier >= 3) this.ring(o, t + 0.1, 1568, [1, 2.01, 3.02, 4.1], 1.8, 0.06 * v);
        break;
      }
      // --- Boss: the King Rat's dog and cannon, the army's horn ---
      case 'bark':
        // Two-part "woof": a voiced low growl-pitch with a noisy mouth burst
        for (const dt of [0, 0.16]) {
          this.tone(o, t + dt, { type: 'sawtooth', f0: 210 * k, f1: 120 * k, dur: 0.13, vol: 0.22 * v, curve: 'lin' });
          this.tone(o, t + dt, { type: 'square', f0: 420 * k, f1: 260 * k, dur: 0.1, vol: 0.05 * v, curve: 'lin' });
          this.hiss(o, t + dt, { type: 'bandpass', f0: 900, f1: 500, dur: 0.12, vol: 0.25 * v, q: 2 });
        }
        break;
      case 'growl':
        this.tone(o, t, { type: 'sawtooth', f0: 75 * k, f1: 60 * k, dur: 0.9, vol: 0.2 * v, attack: 0.1, curve: 'lin' });
        this.hiss(o, t, { type: 'lowpass', f0: 500, dur: 0.9, vol: 0.18 * v, attack: 0.1 });
        break;
      case 'cannon':
        this.hiss(o, t, { type: 'highpass', f0: 2500, dur: 0.05, vol: 0.5 * v }); // crack
        this.hiss(o, t + 0.3, { type: 'lowpass', f0: 300, f1: 80, dur: 1.4, vol: 0.3 * v, attack: 0.2 }); // rolling echo
        this.tone(o, t, { f0: 70 * k, f1: 28, dur: 0.6, vol: 1.0 * v }); // deep boom
        this.hiss(o, t, { type: 'lowpass', f0: 1800, f1: 200, dur: 0.7, vol: 0.8 * v });
        this.hiss(o, t + 0.01, { type: 'bandpass', f0: 3000, f1: 800, dur: 0.15, vol: 0.4 * v, q: 1 });
        break;
      case 'horn':
        // Ominous war horn: two detuned saws swelling then falling
        this.tone(o, t, { type: 'sawtooth', f0: 98, f1: 92, dur: 1.6, vol: 0.12 * v, attack: 0.25, curve: 'lin' });
        this.tone(o, t, { type: 'sawtooth', f0: 98.8, f1: 92.5, dur: 1.6, vol: 0.12 * v, attack: 0.25, curve: 'lin' });
        this.tone(o, t + 0.9, { type: 'sawtooth', f0: 147, f1: 130, dur: 1.2, vol: 0.1 * v, attack: 0.15, curve: 'lin' });
        break;
      case 'rocket':
        this.tone(o, t, { f0: 95 * k, f1: 40, dur: 0.25, vol: 0.8 * v }); // tube thump
        this.hiss(o, t, { type: 'lowpass', f0: 2500, f1: 400, dur: 0.3, vol: 0.5 * v });
        this.hiss(o, t + 0.02, { type: 'bandpass', f0: 1800, f1: 600, dur: 0.9, vol: 0.25 * v, q: 0.8, attack: 0.05 }); // rocket hiss trailing off
        this.tone(o, t + 0.03, { type: 'sawtooth', f0: 900, f1: 500, dur: 0.6, vol: 0.03 * v });
        break;
      case 'powerup':
        [440, 554, 659, 880, 1109].forEach((f, i) => this.tone(o, t + i * 0.05, { type: 'square', f0: f * k, dur: 0.12, vol: 0.04 * v }));
        this.tone(o, t, { type: 'sawtooth', f0: 200, f1: 1600, dur: 0.35, vol: 0.05 * v });
        break;
      case 'shield':
        this.tone(o, t, { f0: 400 * k, f1: 1400 * k, dur: 0.3, vol: 0.1 * v });
        this.ring(o, t + 0.1, 1200 * k, [1, 1.5, 2.25], 0.5, 0.05 * v);
        break;
      case 'heal':
        [659, 784, 988].forEach((f, i) => this.tone(o, t + i * 0.06, { type: 'sine', f0: f * k, dur: 0.25, vol: 0.06 * v }));
        break;
      case 'banner':
        this.hiss(o, t, { type: 'bandpass', f0: 300, f1: 3000, dur: 0.3, vol: 0.12 * v, q: 0.8 });
        break;
      // --- Player actions & feedback ---
      case 'hurt':
        // Pained "eep!" plus a body hit
        this.chirp(o, t, [[0, 2300], [0.04, 3400], [0.16, 2100]], 0.13 * v, k, 55);
        this.tone(o, t, { f0: 160, f1: 70, dur: 0.12, vol: 0.4 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 1200, dur: 0.08, vol: 0.3 * v });
        break;
      case 'ko':
        // Long falling squeak, a flop, and dizzy little stars
        this.chirp(o, t, [[0, 3200], [0.1, 3500], [0.75, 900]], 0.12 * v, k, 30);
        this.tone(o, t + 0.7, { f0: 120, f1: 50, dur: 0.25, vol: 0.5 * v });
        this.hiss(o, t + 0.7, { type: 'lowpass', f0: 700, dur: 0.2, vol: 0.3 * v });
        [2637, 3136, 2637, 3520].forEach((f, i) => this.tone(o, t + 1.0 + i * 0.14, { type: 'triangle', f0: f, dur: 0.18, vol: 0.035 * v }));
        break;
      case 'revive':
        this.tone(o, t, { f0: 220, f1: 880, dur: 0.6, vol: 0.12 * v, attack: 0.1 });
        [523, 659, 784, 1047].forEach((f, i) => this.tone(o, t + 0.2 + i * 0.08, { type: 'triangle', f0: f, dur: 0.6, vol: 0.06 * v }));
        this.hiss(o, t, { type: 'bandpass', f0: 600, f1: 5000, dur: 0.6, vol: 0.12 * v, attack: 0.2 });
        break;
      case 'teleport-out':
        // Rising whoosh that sucks you away
        this.hiss(o, t, { type: 'bandpass', f0: 300, f1: 6000, dur: 0.55, vol: 0.45 * v, q: 2, attack: 0.25 });
        this.tone(o, t, { f0: 200 * k, f1: 2400 * k, dur: 0.55, vol: 0.12 * v, attack: 0.2 });
        this.tone(o, t, { type: 'triangle', f0: 300 * k, f1: 3600 * k, dur: 0.55, vol: 0.05 * v, attack: 0.2 });
        break;
      case 'teleport-in':
        this.hiss(o, t, { type: 'bandpass', f0: 6000, f1: 300, dur: 0.45, vol: 0.35 * v, q: 2 });
        this.tone(o, t, { f0: 90, f1: 45, dur: 0.3, vol: 0.5 * v });
        this.ring(o, t + 0.05, 1568 * k, [1, 1.5, 2.01, 3], 1.2, 0.06 * v);
        break;
      case 'flag':
        // Pole thunks into the ground, cloth snaps out
        this.tone(o, t, { f0: 150 * k, f1: 70, dur: 0.12, vol: 0.5 * v });
        this.hiss(o, t, { type: 'lowpass', f0: 900, dur: 0.1, vol: 0.3 * v });
        for (let i = 0; i < 3; i++) this.hiss(o, t + 0.12 + i * 0.07, { type: 'bandpass', f0: 700 + i * 250, dur: 0.05, vol: 0.18 * v, q: 1.2 });
        break;
      case 'upgrade':
        // Seeds poured onto the bench, a ratchet, and a power-up shimmer
        for (let i = 0; i < 6; i++) this.ring(o, t + i * 0.035 + Math.random() * 0.02, 2200 + Math.random() * 1600, [1, 2.3], 0.08, 0.03 * v);
        this.hiss(o, t + 0.25, { type: 'bandpass', f0: 2500, dur: 0.02, vol: 0.3 * v, q: 4 });
        this.hiss(o, t + 0.3, { type: 'bandpass', f0: 1800, dur: 0.02, vol: 0.3 * v, q: 4 });
        [523, 784, 1047, 1568].forEach((f, i) => this.tone(o, t + 0.35 + i * 0.06, { type: 'triangle', f0: f * k, dur: 0.35, vol: 0.06 * v }));
        this.tone(o, t + 0.35, { type: 'sawtooth', f0: 200, f1: 1200, dur: 0.3, vol: 0.03 * v });
        break;
      case 'reload':
        this.hiss(o, t, { type: 'bandpass', f0: 1500 * k, dur: 0.03, vol: 0.3 * v, q: 3 });
        this.tone(o, t, { f0: 300 * k, f1: 180, dur: 0.04, vol: 0.12 * v });
        this.hiss(o, t + 0.09, { type: 'bandpass', f0: 2600 * k, dur: 0.025, vol: 0.35 * v, q: 4 });
        this.tone(o, t + 0.09, { type: 'square', f0: 1200 * k, dur: 0.015, vol: 0.03 * v });
        break;
      case 'dry-fire':
        this.hiss(o, t, { type: 'bandpass', f0: 3800, dur: 0.012, vol: 0.25 * v, q: 5 });
        this.tone(o, t, { type: 'square', f0: 900, f1: 700, dur: 0.02, vol: 0.03 * v });
        break;
      case 'grapple-fire':
        // Spring twang + line zipping out
        this.tone(o, t, { type: 'triangle', f0: 600 * k, f1: 260 * k, dur: 0.12, vol: 0.12 * v });
        this.hiss(o, t, { type: 'bandpass', f0: 1800, f1: 5000, dur: 0.35, vol: 0.25 * v, q: 3, attack: 0.01 });
        this.tone(o, t, { type: 'sawtooth', f0: 2400, f1: 900, dur: 0.3, vol: 0.02 * v });
        break;
      case 'grapple-latch':
        this.tone(o, t, { f0: 220 * k, f1: 110, dur: 0.08, vol: 0.4 * v });
        this.ring(o, t, 1300 * k, [1, 2.71, 4.2], 0.2, 0.07 * v);
        this.hiss(o, t, { type: 'highpass', f0: 3000, dur: 0.02, vol: 0.25 * v });
        break;
      case 'grapple-reel':
        this.hiss(o, t, { type: 'bandpass', f0: 3200 * k, dur: 0.01, vol: 0.18 * v, q: 5 });
        this.tone(o, t, { type: 'square', f0: 1700 * k, dur: 0.008, vol: 0.02 * v });
        break;
      case 'glider-open':
        // Canopy fills with air: soft whump and fluttering cloth
        this.hiss(o, t, { type: 'lowpass', f0: 900, f1: 200, dur: 0.3, vol: 0.5 * v, attack: 0.04 });
        this.tone(o, t + 0.03, { f0: 95, f1: 55, dur: 0.2, vol: 0.3 * v });
        for (let i = 0; i < 4; i++) this.hiss(o, t + i * 0.05, { type: 'bandpass', f0: 1200 - i * 150, dur: 0.04, vol: 0.15 * v, q: 1 });
        break;
      case 'glider-close':
        for (let i = 0; i < 3; i++) this.hiss(o, t + i * 0.06, { type: 'bandpass', f0: 900 + i * 200, dur: 0.05, vol: 0.13 * v, q: 1 });
        this.hiss(o, t + 0.15, { type: 'bandpass', f0: 2400, dur: 0.02, vol: 0.2 * v, q: 3 });
        break;
      case 'heartbeat':
        this.tone(o, t, { f0: 62, f1: 40, dur: 0.12, vol: 0.5 * v, attack: 0.01 });
        this.tone(o, t + 0.17, { f0: 55, f1: 38, dur: 0.14, vol: 0.38 * v, attack: 0.01 });
        break;
      // --- Enemies & battle ---
      case 'alert':
        // Sharp "you've been seen" sting: dissonant metallic stab with a swell
        this.hiss(o, t, { type: 'bandpass', f0: 2000, f1: 5000, dur: 0.12, vol: 0.15 * v, q: 2, attack: 0.06 });
        this.tone(o, t + 0.06, { type: 'triangle', f0: 1318 * k, dur: 0.5, vol: 0.09 * v });
        this.tone(o, t + 0.06, { type: 'triangle', f0: 1396 * k, dur: 0.45, vol: 0.07 * v });
        this.tone(o, t + 0.06, { type: 'sawtooth', f0: 330 * k, f1: 311 * k, dur: 0.4, vol: 0.04 * v });
        break;
      case 'whiz':
        // Projectile zipping past your ear
        this.hiss(o, t, { type: 'bandpass', f0: 4200 * k, f1: 900, dur: 0.18, vol: 0.4 * v, q: 3, attack: 0.04 });
        this.tone(o, t, { f0: 1900 * k, f1: 800 * k, dur: 0.16, vol: 0.05 * v, attack: 0.03 });
        break;
      case 'whistle': {
        // Incoming shell: falling whistle that swells right up to impact
        const d = opts.dur ?? 1.5;
        const osc = ctx.createOscillator();
        osc.frequency.setValueAtTime(2600 * k, t);
        osc.frequency.exponentialRampToValueAtTime(700 * k, t + d);
        const vib = ctx.createOscillator();
        vib.frequency.value = 9;
        const vg = ctx.createGain();
        vg.gain.value = 25;
        vib.connect(vg).connect(osc.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.08 * v, t + d * 0.9);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.05);
        osc.connect(g).connect(o);
        osc.start(t); vib.start(t);
        osc.stop(t + d + 0.1); vib.stop(t + d + 0.1);
        this.hiss(o, t, { type: 'bandpass', f0: 3000, f1: 900, dur: d, vol: 0.08 * v, q: 4, attack: d * 0.8 });
        break;
      }
      case 'fuse': {
        // Spitting, crackling fuse
        const d = opts.dur ?? 1.3;
        this.hiss(o, t, { type: 'highpass', f0: 4500, dur: d, vol: 0.2 * v, attack: 0.05 });
        for (let i = 0; i < d * 30; i++) this.hiss(o, t + Math.random() * d, { type: 'bandpass', f0: 2000 + Math.random() * 5000, dur: 0.01, vol: 0.18 * v, q: 4 });
        break;
      }
      case 'victory':
        this.brass(o, t, [392, 523], 0.18, 0.09 * v);
        this.brass(o, t + 0.2, [523, 659, 784], 0.9, 0.1 * v);
        this.tone(o, t + 0.2, { f0: 110, f1: 70, dur: 0.6, vol: 0.4 * v }); // timpani
        this.ring(o, t + 0.2, 2093, [1, 2.01, 3.02], 1.2, 0.03 * v);
        break;
      case 'fanfare':
        [[0, [392, 494, 587]], [0.22, [392, 494, 587]], [0.44, [523, 659, 784]], [0.9, [523, 659, 784, 1047]]].forEach(([dt, ch]) =>
          this.brass(o, t + (dt as number), ch as number[], (dt as number) === 0.9 ? 1.8 : 0.18, 0.1 * v));
        for (let i = 0; i < 6; i++) this.tone(o, t + 0.9 + i * 0.05, { f0: 90 - i * 4, f1: 55, dur: 0.2, vol: 0.25 * v }); // timpani roll
        this.ring(o, t + 0.9, 2093, [1, 2.01, 3.02, 4.1], 2.5, 0.05 * v);
        break;
      case 'angel':
        // Heavenly guardian brushing past: soft "aah" with a bell
        this.choir(o, t, [880 * k, 1108 * k], 0.7, 0.05 * v);
        this.ring(o, t, 2637 * k, [1, 2.01], 0.8, 0.03 * v);
        break;
      // --- World one-shots ---
      case 'drip':
        this.tone(o, t, { f0: 1100 * k, f1: 2300 * k, dur: 0.05, vol: 0.12 * v, attack: 0.002 });
        this.tone(o, t + 0.04, { f0: 700 * k, f1: 1400 * k, dur: 0.08, vol: 0.04 * v });
        break;
      case 'owl':
        for (const [dt, d] of [[0, 0.35], [0.55, 0.15], [0.75, 0.5]]) this.tone(o, t + dt, { f0: 420 * k, f1: 360 * k, dur: d, vol: 0.07 * v, attack: 0.05 });
        break;
      case 'frog':
        for (let i = 0; i < 2; i++) {
          this.tone(o, t + i * 0.16, { type: 'sawtooth', f0: 210 * k, f1: 160 * k, dur: 0.1, vol: 0.05 * v });
          this.hiss(o, t + i * 0.16, { type: 'bandpass', f0: 700 * k, dur: 0.08, vol: 0.06 * v, q: 6 });
        }
        break;
      case 'sonar':
        // Hamster squeak-sonar: a bright chirp and its echoes coming back off the rock
        this.chirp(o, t, [[0, 3400], [0.05, 4200], [0.1, 3000]], 0.12 * v, k, 60);
        for (let i = 1; i <= 4; i++) this.tone(o, t + 0.18 * i, { f0: 3800 * k, f1: 3000 * k, dur: 0.08, vol: (0.05 / i) * v });
        this.ring(o, t + 0.05, 1760 * k, [1, 2.01], 1.4, 0.03 * v);
        break;
      case 'twinkle':
        [0, 1, 2].forEach((i) => this.tone(o, t + i * 0.09, { type: 'sine', f0: (2093 + i * 523) * k, dur: 0.5, vol: 0.025 * v }));
        break;
      case 'click':
        this.hiss(o, t, { type: 'bandpass', f0: 2800, dur: 0.012, vol: 0.15 * v, q: 3 });
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Footsteps & landings, per ground material
  // ---------------------------------------------------------------------------

  private lastStep = 0;

  /**
   * One footfall on `surface`. `run` 0..1 makes it heavier and brighter. Each
   * material layers a heel transient with its own texture (grass swish, gritty
   * dirt, hollow wood knock, wet slap…), randomised so no two steps match.
   */
  footstep(surface: FootSurface, at: THREE.Vector3, o: { vol?: number; run?: number; pitch?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    if (ctx.currentTime - this.lastStep < 0.05) return;
    this.lastStep = ctx.currentTime;
    const run = o.run ?? 0;
    const v = (o.vol ?? 1) * (0.8 + Math.random() * 0.4) * (0.8 + run * 0.5) * STEP_BALANCE[surface];
    const k = (o.pitch ?? 1) * (0.92 + Math.random() * 0.16);
    const t = ctx.currentTime + 0.005;
    const d = this.out(at, 0.8);
    this.surfaceHit(d, t, surface, v, k, run, false);
  }

  /** Landing from a jump/fall: `impact` in m/s scales weight and adds debris. */
  land(surface: FootSurface, at: THREE.Vector3, impact: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const heavy = Math.min(1, Math.max(0, (impact - 2) / 9));
    const t = ctx.currentTime + 0.005;
    const d = this.out(at, 1.2);
    const v = 0.9 + heavy * 1.4;
    // Body hitting the ground, then two "feet" settling a moment later
    this.tone(d, t, { f0: 130 - heavy * 40, f1: 50, dur: 0.08 + heavy * 0.12, vol: (0.15 + heavy * 0.45) * (surface === 'water' || surface === 'cloud' ? 0.4 : 1) });
    this.surfaceHit(d, t, surface, v, 0.85, 1, true);
    if (heavy > 0.2) this.surfaceHit(d, t + 0.07, surface, v * 0.4, 1.05, 0.5, false);
    if (heavy > 0.5) this.duck(0.15 * heavy, 0.1);
  }

  private surfaceHit(d: AudioNode, t: number, surface: FootSurface, v: number, k: number, run: number, land: boolean): void {
    const L = land ? 1.6 : 1; // landings ring longer
    switch (surface) {
      case 'grass':
        this.hiss(d, t, { type: 'bandpass', f0: (2600 + run * 900) * k, dur: 0.07 * L, vol: 0.11 * v, q: 0.9, attack: 0.012 });
        this.hiss(d, t + 0.02, { type: 'highpass', f0: 5000 * k, dur: 0.05 * L, vol: 0.05 * v, attack: 0.01 }); // blades brushing
        this.tone(d, t, { f0: 95 * k, f1: 60, dur: 0.04, vol: 0.06 * v });
        break;
      case 'dirt':
        this.hiss(d, t, { type: 'lowpass', f0: 1100 * k, dur: 0.05 * L, vol: 0.14 * v });
        this.tone(d, t, { f0: 110 * k, f1: 65, dur: 0.05, vol: 0.09 * v });
        for (let i = 0; i < 2 + run * 2; i++) this.hiss(d, t + 0.01 + Math.random() * 0.04, { type: 'bandpass', f0: (2200 + Math.random() * 1800) * k, dur: 0.012, vol: 0.06 * v, q: 3 }); // grit
        break;
      case 'tunnel':
        this.hiss(d, t, { type: 'lowpass', f0: 800 * k, dur: 0.06 * L, vol: 0.16 * v });
        this.tone(d, t, { f0: 95 * k, f1: 55, dur: 0.06, vol: 0.1 * v });
        this.hiss(d, t + 0.015, { type: 'bandpass', f0: 1800 * k, dur: 0.02, vol: 0.05 * v, q: 2 });
        break;
      case 'sand':
        this.hiss(d, t, { type: 'bandpass', f0: 1600 * k, f1: 1100, dur: 0.1 * L, vol: 0.13 * v, q: 0.6, attack: 0.02 });
        this.hiss(d, t + 0.01, { type: 'highpass', f0: 6000, dur: 0.06, vol: 0.04 * v, attack: 0.015 });
        break;
      case 'stone':
        this.hiss(d, t, { type: 'highpass', f0: 3500 * k, dur: 0.015, vol: 0.14 * v });
        this.tone(d, t, { type: 'triangle', f0: 1900 * k, f1: 1500, dur: 0.018, vol: 0.035 * v });
        this.hiss(d, t, { type: 'bandpass', f0: 900 * k, dur: 0.03 * L, vol: 0.1 * v, q: 2.5 });
        if (Math.random() < 0.25 + run * 0.2) this.hiss(d, t + 0.03 + Math.random() * 0.04, { type: 'bandpass', f0: 4500, dur: 0.01, vol: 0.05 * v, q: 4 }); // pebble skitter
        break;
      case 'wood':
        this.tone(d, t, { f0: 240 * k, f1: 190, dur: 0.06 * L, vol: 0.14 * v });
        this.tone(d, t, { f0: 480 * k, f1: 420, dur: 0.025, vol: 0.05 * v });
        this.hiss(d, t, { type: 'bandpass', f0: 1300 * k, dur: 0.03, vol: 0.1 * v, q: 4 });
        if (Math.random() < 0.12) this.hiss(d, t + 0.05, { type: 'bandpass', f0: 420 * k, f1: 350, dur: 0.15, vol: 0.05 * v, q: 8, attack: 0.04 }); // creak
        break;
      case 'leaf':
        for (let i = 0; i < 3 + run * 2; i++) this.hiss(d, t + Math.random() * 0.05 * L, { type: 'bandpass', f0: (3000 + Math.random() * 3000) * k, dur: 0.015, vol: 0.08 * v, q: 2 });
        this.hiss(d, t, { type: 'bandpass', f0: 1800 * k, dur: 0.06, vol: 0.06 * v, q: 0.8, attack: 0.01 });
        break;
      case 'fungus':
        // Spongy, rubbery squish
        this.tone(d, t, { type: 'triangle', f0: 190 * k, f1: 110, dur: 0.09 * L, vol: 0.12 * v });
        this.hiss(d, t, { type: 'lowpass', f0: 650 * k, dur: 0.08 * L, vol: 0.12 * v, attack: 0.01 });
        this.hiss(d, t + 0.03, { type: 'bandpass', f0: 1400 * k, f1: 900, dur: 0.05, vol: 0.04 * v, q: 6 });
        break;
      case 'metal':
        this.ring(d, t, 1500 * k, [1, 2.71, 5.15], 0.09 * L, 0.05 * v);
        this.hiss(d, t, { type: 'highpass', f0: 4000, dur: 0.012, vol: 0.12 * v });
        this.tone(d, t, { f0: 180 * k, f1: 120, dur: 0.04, vol: 0.06 * v });
        break;
      case 'plastic':
        this.tone(d, t, { type: 'triangle', f0: 650 * k, f1: 480, dur: 0.035 * L, vol: 0.09 * v });
        this.hiss(d, t, { type: 'bandpass', f0: 2800 * k, dur: 0.015, vol: 0.12 * v, q: 3 });
        break;
      case 'bedding':
        // Wood shavings & paper bedding: soft crinkly rustle
        this.hiss(d, t, { type: 'lowpass', f0: 1600 * k, dur: 0.07 * L, vol: 0.1 * v, attack: 0.008 });
        for (let i = 0; i < 3; i++) this.hiss(d, t + Math.random() * 0.05, { type: 'bandpass', f0: (2500 + Math.random() * 2500) * k, dur: 0.012, vol: 0.04 * v, q: 3 });
        break;
      case 'water':
        this.hiss(d, t, { type: 'bandpass', f0: 900 * k, f1: 2600, dur: 0.12 * L, vol: 0.22 * v, q: 1.1 });
        this.tone(d, t + 0.01, { f0: 450 * k, f1: 1200 * k, dur: 0.05, vol: 0.05 * v }); // bubble
        if (Math.random() < 0.5) this.tone(d, t + 0.06, { f0: 800 * k, f1: 1700 * k, dur: 0.03, vol: 0.03 * v });
        this.hiss(d, t + 0.04, { type: 'highpass', f0: 5000, dur: 0.08 * L, vol: 0.04 * v }); // droplets
        break;
      case 'cloud':
        this.hiss(d, t, { type: 'bandpass', f0: 900 * k, dur: 0.12 * L, vol: 0.08 * v, q: 0.6, attack: 0.03 });
        if (Math.random() < 0.3) this.tone(d, t, { f0: 2637 * k, dur: 0.25, vol: 0.012 * v });
        break;
    }
  }

  /** Pitched vocal squeak through a series of [time, Hz] points with vibrato. */
  private chirp(dst: AudioNode, t: number, pts: [number, number][], vol: number, k: number, vibHz: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pts[0][1] * k, t);
    for (const [dt, f] of pts.slice(1)) osc.frequency.linearRampToValueAtTime(f * k, t + dt);
    const vib = ctx.createOscillator();
    vib.frequency.value = vibHz;
    const vg = ctx.createGain();
    vg.gain.value = 80;
    vib.connect(vg).connect(osc.frequency);
    const end = pts[pts.length - 1][0];
    const g = ctx.createGain();
    this.env(g, t, vol, 0.012, end);
    osc.connect(g).connect(dst);
    osc.start(t); vib.start(t);
    osc.stop(t + end + 0.1); vib.stop(t + end + 0.1);
  }

  /** Brass-like chord: saws through a filter that opens on the attack. */
  private brass(dst: AudioNode, t: number, freqs: number[], dur: number, vol: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(3200, t + 0.06);
    lp.frequency.exponentialRampToValueAtTime(1200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
    lp.connect(g).connect(dst);
    for (const f of freqs) for (const det of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = det;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.3);
    }
  }

  /** Breathy "aah" voices: saws through two vowel formants. */
  private choir(dst: AudioNode, t: number, freqs: number[], dur: number, vol: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dst);
    for (const fq of [800, 1150]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fq;
      bp.Q.value = 5;
      bp.connect(g);
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f / 2;
        osc.detune.value = (Math.random() - 0.5) * 14;
        osc.connect(bp);
        osc.start(t);
        osc.stop(t + dur + 0.05);
      }
    }
  }

  private buzzBlip(dst: AudioNode, t: number, f: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f * 0.9, t);
    osc.frequency.linearRampToValueAtTime(f * 1.15, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.03, dur);
    osc.connect(lp).connect(g).connect(dst);
    osc.start(t);
    osc.stop(t + dur + 0.1);
  }

  // ---------------------------------------------------------------------------
  // Ambient loops
  // ---------------------------------------------------------------------------

  private loopNoise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start();
    return src;
  }

  private startLoops(): void {
    const ctx = this.ctx!;
    // Wind: lowpassed noise with slowly moving cutoff
    {
      const src = this.loopNoise();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      filter.Q.value = 0.6;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      src.connect(filter).connect(gain).connect(this.amb);
      this.wind = { src, filter, gain };
    }
    // Water babble: bandpassed noise, faded in near water
    {
      const src = this.loopNoise();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1100;
      f.Q.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3.3;
      const lg = ctx.createGain();
      lg.gain.value = 400;
      lfo.connect(lg).connect(f.frequency);
      lfo.start();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(this.amb);
      this.water = { gain };
    }
    // Ball rolling rumble
    {
      const src = this.loopNoise();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 200;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfx);
      this.roll = { filter, gain };
    }
    // Railgun charge whine
    {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(gain).connect(this.sfx);
      osc.start();
      osc2.start();
      this.charge = { osc, osc2, gain };
    }
    // Bee swarm buzz
    {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 210;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 7;
      const lg = ctx.createGain();
      lg.gain.value = 18;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1200;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(lp).connect(gain).connect(this.sfx);
      osc.start();
      this.buzz = { osc, gain, lfo };
    }
    // Toy plane engine: a buzzy two-stroke drone with a throbbing propeller beat
    {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 70;
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 141;
      const throb = ctx.createOscillator();
      throb.frequency.value = 22;
      const td = ctx.createGain();
      td.gain.value = 0.35;
      const amp = ctx.createGain();
      amp.gain.value = 0.65;
      throb.connect(td).connect(amp.gain);
      throb.start();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const mix2 = ctx.createGain();
      mix2.gain.value = 0.35;
      osc.connect(amp);
      osc2.connect(mix2).connect(amp);
      amp.connect(lp).connect(gain).connect(this.sfx);
      osc.start();
      osc2.start();
      this.engine = { osc, osc2, lp, gain };
    }
    // Air rush (falling, gliding, being reeled in) + a whistle at speed
    {
      const src = this.loopNoise();
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 400;
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfx);
      const whistle = ctx.createBiquadFilter();
      whistle.type = 'bandpass';
      whistle.frequency.value = 1800;
      whistle.Q.value = 12;
      const wgain = ctx.createGain();
      wgain.gain.value = 0;
      src.connect(whistle).connect(wgain).connect(this.sfx);
      this.rush = { filter, gain, whistle, wgain };
    }
    // Paraglider: fabric flutter (noise through a low band, amplitude-wobbled like a flag)
    // over a gentle airy breeze, plus a faint singing hum from the taut lines
    {
      const src = this.loopNoise();
      const cloth = ctx.createBiquadFilter();
      cloth.type = 'bandpass';
      cloth.frequency.value = 260;
      cloth.Q.value = 1.4;
      const flutter = ctx.createGain();
      flutter.gain.value = 0.55;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 7;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.45;
      lfo.connect(lfoDepth).connect(flutter.gain);
      lfo.start();
      const breeze = ctx.createBiquadFilter();
      breeze.type = 'lowpass';
      breeze.frequency.value = 650;
      breeze.Q.value = 0.5;
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(cloth).connect(flutter).connect(gain);
      src.connect(breeze).connect(breezeGain).connect(gain);
      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 520;
      const humGain = ctx.createGain();
      humGain.gain.value = 0;
      hum.connect(humGain).connect(gain);
      hum.start();
      gain.connect(this.sfx);
      this.glide = { gain, cloth, lfo, lfoDepth, breeze, hum, humGain };
    }
    // Leaves rustling in the gusts
    {
      const src = this.loopNoise();
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 4200;
      filter.Q.value = 0.8;
      const am = ctx.createGain();
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 11;
      const lg = ctx.createGain();
      lg.gain.value = 0.5;
      am.gain.value = 0.5;
      lfo.connect(lg).connect(am.gain);
      lfo.start();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(am).connect(gain).connect(this.amb);
      this.leaves = { filter, gain };
    }
    // Underground: deep earthy drone
    {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.amb);
      for (const [f, vol] of [[41, 0.5], [61.7, 0.25], [82.4, 0.12]]) {
        const osc = ctx.createOscillator();
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = vol;
        osc.connect(g).connect(gain);
        osc.start();
      }
      const src = this.loopNoise();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180;
      const ng = ctx.createGain();
      ng.gain.value = 1.5;
      src.connect(lp).connect(ng).connect(gain);
      this.cave = { gain };
    }
    // Indoors: soft room tone (outside ambience is muffled separately)
    {
      const src = this.loopNoise();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 350;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(lp).connect(gain).connect(this.amb);
      this.room = { gain };
    }
  }

  /** Per-frame: listener + ambience. */
  update(dt: number, s: AudioFrame): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.time += dt;
    const L = ctx.listener;
    const cam = s.camera;
    this.listenerPos.copy(cam.position);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const t = ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(cam.position.x, t, 0.02);
      L.positionY.setTargetAtTime(cam.position.y, t, 0.02);
      L.positionZ.setTargetAtTime(cam.position.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.setTargetAtTime(up.x, t, 0.02); L.upY.setTargetAtTime(up.y, t, 0.02); L.upZ.setTargetAtTime(up.z, t, 0.02);
    } else {
      L.setPosition(cam.position.x, cam.position.y, cam.position.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }

    const outdoors = s.env === 'outdoor';
    const gust = 0.5 + 0.5 * Math.sin(this.time * 0.23) * Math.sin(this.time * 0.61 + 1);
    if (this.wind) {
      const w = s.env === 'heaven' ? 0.035 : s.env === 'cave' ? 0.004 : s.inside ? 0.012 : 0.05;
      this.wind.gain.gain.setTargetAtTime(w * (0.5 + gust), t, 0.5);
      this.wind.filter.frequency.setTargetAtTime((s.inside ? 180 : 300) + gust * (s.inside ? 150 : 600), t, 0.5);
    }
    this.leaves?.gain.gain.setTargetAtTime(outdoors && !s.inside ? Math.max(0, gust - 0.35) * 0.05 : 0, t, 0.4);
    this.cave?.gain.gain.setTargetAtTime(s.env === 'cave' ? 0.05 : 0, t, 0.8);
    this.room?.gain.gain.setTargetAtTime(s.env === 'home' ? 0.02 : 0, t, 0.5);

    // Reverb follows the space you're in
    this.space = s.env;
    const [rs, rl] = s.env === 'cave' ? [0.18, 0.5] : s.env === 'heaven' ? [0.05, 0.6] : s.env === 'home' ? [0.4, 0.03] : [0.12, 0.05];
    this.revSmall.gain.setTargetAtTime(rs, t, 0.6);
    this.revLarge.gain.setTargetAtTime(rl, t, 0.6);

    // Low health: muffle the world and bring in a heartbeat that speeds up as you weaken
    const hurt = Math.max(0, Math.min(1, (0.35 - s.health) / 0.3));
    this.hpFilter.frequency.setTargetAtTime(s.paused ? 900 : hurt > 0 ? 20000 * Math.pow(0.08, hurt) + 700 : 20000, t, s.paused ? 0.15 : 0.3);
    if (hurt > 0 && s.health > 0 && !s.paused) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT = 60 / (70 + hurt * 50);
        this.play('heartbeat', { vol: 0.6 + hurt * 0.8 });
      }
    } else this.beatT = 0;

    // Wind rushing past while falling, gliding or zipping along the grapple line
    if (this.rush) {
      const sp = Math.max(0, s.airSpeed - 3);
      // The roar is for falling and launches only; under the canopy you hear the glide loop instead
      const lvl = s.gliding ? 0 : Math.min(0.35, sp * sp * 0.0016);
      this.rush.gain.gain.setTargetAtTime(lvl, t, s.gliding ? 0.25 : 0.12);
      this.rush.filter.frequency.setTargetAtTime(300 + sp * 70, t, 0.12);
      this.rush.wgain.gain.setTargetAtTime(s.gliding ? 0 : Math.min(0.05, Math.max(0, sp - 6) * 0.004), t, 0.15);
      this.rush.whistle.frequency.setTargetAtTime(1200 + sp * 60 + Math.sin(this.time * 3) * 120, t, 0.1);
    }
    if (this.glide) {
      const g = this.glide;
      const sp = s.gliding ? s.airSpeed : 0;
      this.glideLevel += ((s.gliding ? 1 : 0) - this.glideLevel) * Math.min(1, dt * 3);
      // Faster flight: the cloth flaps quicker and brighter, the breeze opens up, the lines sing higher
      g.gain.gain.setTargetAtTime(this.glideLevel * (0.09 + Math.min(0.07, sp * 0.005)), t, 0.15);
      g.lfo.frequency.setTargetAtTime(5 + Math.min(9, sp * 0.6) + Math.sin(this.time * 0.7) * 0.8, t, 0.2);
      g.lfoDepth.gain.setTargetAtTime(0.35 + Math.min(0.25, sp * 0.02), t, 0.2);
      g.cloth.frequency.setTargetAtTime(220 + sp * 18, t, 0.2);
      g.breeze.frequency.setTargetAtTime(500 + sp * 45, t, 0.2);
      g.hum.frequency.setTargetAtTime(480 + sp * 14 + Math.sin(this.time * 1.3) * 12, t, 0.2);
      g.humGain.gain.setTargetAtTime(Math.max(0, sp - 6) * 0.004, t, 0.3);
    }
    // Grapple ratchet: faster clicks the faster you're reeled in
    if (s.reel > 0.5) {
      this.reelT -= dt;
      if (this.reelT <= 0) {
        this.reelT = Math.max(0.035, 0.6 / s.reel);
        this.play('grapple-reel', { at: this.listenerPos.clone().add(fwd.clone().multiplyScalar(2)), vol: 0.7, pitch: 0.8 + Math.min(0.6, s.reel / 40) });
      }
    }

    this.water?.gain.gain.setTargetAtTime(outdoors ? s.nearWater * 0.05 : 0, t, 0.4);
    if (this.roll) {
      this.roll.gain.gain.setTargetAtTime(Math.min(0.4, s.ballRoll * 0.05), t, 0.05);
      this.roll.filter.frequency.setTargetAtTime(120 + s.ballRoll * 60, t, 0.05);
    }
    if (this.charge) {
      this.charge.gain.gain.setTargetAtTime(s.charge > 0 ? 0.03 + s.charge * 0.07 : 0, t, 0.03);
      this.charge.osc.frequency.setTargetAtTime(180 + s.charge * 900, t, 0.03);
      this.charge.osc2.frequency.setTargetAtTime(360 + s.charge * 2400 + (s.charge >= 1 ? Math.sin(this.time * 40) * 80 : 0), t, 0.03);
    }
    this.buzz?.gain.gain.setTargetAtTime(Math.min(0.08, s.bees * 0.02), t, 0.1);
    if (this.engine) {
      const on = s.engine ?? 0;
      const th = Math.max(0, Math.min(1, on));
      this.engine.gain.gain.setTargetAtTime(on > 0 && !s.paused ? 0.05 + th * 0.06 : 0, t, 0.15);
      this.engine.osc.frequency.setTargetAtTime(62 + th * 70, t, 0.2);
      this.engine.osc2.frequency.setTargetAtTime(126 + th * 142, t, 0.2);
      this.engine.lp.frequency.setTargetAtTime(500 + th * 1400, t, 0.2);
    }

    // Critters: birds by day, crickets at night, placed around the listener
    this.nextCritter -= dt;
    const around = (r0: number, r1: number, h = 3) => {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
      return cam.position.clone().add(new THREE.Vector3(Math.cos(a) * r, h * Math.random(), Math.sin(a) * r));
    };
    if (this.nextCritter <= 0 && outdoors && !s.inside) {
      this.nextCritter = s.night ? 0.5 + Math.random() * 1.2 : 1.5 + Math.random() * 4;
      const at = around(12, 37, 6);
      if (s.night) this.cricketChirp(at);
      else this.birdCall(at);
    }
    // Night: the odd owl in the trees, frogs by the water
    if (outdoors && s.night && !s.inside) {
      this.nightCritterT -= dt;
      if (this.nightCritterT <= 0) {
        this.nightCritterT = 6 + Math.random() * 10;
        if (s.nearWater > 0.2 && Math.random() < 0.6) this.play('frog', { at: around(6, 16, 0.5), pitch: 0.8 + Math.random() * 0.5 });
        else this.play('owl', { at: around(25, 45, 12), pitch: 0.9 + Math.random() * 0.2 });
      }
    }
    // Caves drip; heaven twinkles
    if (s.env === 'cave') {
      this.dripT -= dt;
      if (this.dripT <= 0) {
        this.dripT = 0.8 + Math.random() * 3;
        this.play('drip', { at: around(2, 9, 2), pitch: 0.7 + Math.random() * 0.8, vol: 0.6 + Math.random() * 0.6 });
      }
    }
    if (s.env === 'heaven') {
      this.heavenT -= dt;
      if (this.heavenT <= 0) {
        this.heavenT = 2 + Math.random() * 4;
        this.play('twinkle', { at: around(5, 20, 6), pitch: [1, 1.122, 1.335, 1.498][Math.floor(Math.random() * 4)] });
      }
    }
  }

  private birdCall(at: THREE.Vector3): void {
    const o = this.out(at, 2.5);
    const t = this.ctx!.currentTime + 0.01;
    const base = 2400 + Math.random() * 2200;
    const kind = Math.floor(Math.random() * 3);
    const notes = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < notes; i++) {
      const tt = t + i * (kind === 0 ? 0.11 : 0.16);
      if (kind === 0) this.tone(o, tt, { f0: base * 1.3, f1: base * 0.8, dur: 0.07, vol: 0.05 });
      else if (kind === 1) this.tone(o, tt, { f0: base, f1: base * (i % 2 ? 1.4 : 0.9), dur: 0.12, vol: 0.04, curve: 'lin' });
      else this.tone(o, tt, { f0: base * 0.7, f1: base * 1.2, dur: 0.05, vol: 0.05 });
    }
  }

  private cricketChirp(at: THREE.Vector3): void {
    const o = this.out(at, 1.5);
    const t = this.ctx!.currentTime + 0.01;
    const f = 4200 + Math.random() * 600;
    for (let i = 0; i < 3; i++) this.tone(o, t + i * 0.045, { f0: f, dur: 0.025, vol: 0.03, attack: 0.003 });
  }
}

export const audio = new AudioEngine();
