import { WEAPON_IDS, type WeaponId } from '../combat/weapons';
import { CONFIG } from '../game/config';
import { LocalTransport } from './LocalTransport';
import { Lobby } from './Lobby';
import { inviteLink, makeRoomCode, MAX_PLAYERS, normalizeRoomCode } from './netConfig';
import type { CollectibleInfo, NetMessage, PlayerProfile, PlayerSnapshot, Progress, Vec3 } from './protocol';
import { PROTOCOL_VERSION } from './protocol';
import { Listeners, type Transport } from './Transport';
import { TrysteroTransport } from './TrysteroTransport';

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';
export type NetRole = 'solo' | 'host' | 'guest';

/** Game messages handled by the game itself (world, enemies, effects). */
export type GameMsg = Extract<NetMessage, { type: 'prog' | 'flags' | 'enemies' | 'enemy-hit' | 'enemy-killed' | 'rat-hit' | 'den-cleared' | 'pebble' | 'toast' | 'door' | 'noise' | 'voice' | 'pvp' | 'boss' | 'deep' }>;
/** Of those, the ones only the host may send. */
const FROM_HOST = new Set(['flags', 'enemies', 'enemy-killed', 'rat-hit', 'den-cleared', 'pebble', 'toast']);
/** …and the ones only the host acts on. */
const TO_HOST = new Set(['prog', 'enemy-hit', 'noise']);

/**
 * The game's single entry point for networking.
 *
 * Sessions: you **host** (get a room code; optionally list it publicly in the
 * lobby) or **join** with a code (or from the public list / an invite link).
 * Up to 8 hamsters per room.
 *
 * Authority:
 *  - Each player owns their own hamster's movement & stats (sends snapshots).
 *  - The **host** owns the shared world: collectibles, the clock, and all the
 *    raiders (guests see puppets and send their hits to the host).
 *  - If the host leaves, the remaining player with the lowest id takes over
 *    (everyone computes the same answer) and announces itself.
 *
 * Solo play is just "host with no peers", so gameplay code never needs a
 * separate offline path.
 */
export class NetworkManager {
  status: NetStatus = 'offline';
  role: NetRole = 'solo';
  /** Room code while in a session. */
  code: string | null = null;
  /** Hosting publicly (listed in the lobby)? */
  isPublic = false;
  /** Last connection problem, for the menu. */
  problem = '';
  readonly lobby = new Lobby();
  private transport: Transport = new LocalTransport();
  private hostPeer: string | null = null;
  private seq = 0;
  private sendAccumulator = 0;
  private findTimer = 0;
  private hostedAt = 0;
  private readonly profiles = new Map<string, PlayerProfile>();
  private where = '';

  readonly onStatus = new Listeners<(s: NetStatus) => void>();
  /** Role/room/host changed (for the menu and HUD). */
  readonly onSession = new Listeners<() => void>();
  /** We just became the host (started hosting, or took over from a host who left). */
  readonly onBecameHost = new Listeners<() => void>();
  readonly onPeerJoined = new Listeners<(profile: PlayerProfile) => void>();
  readonly onPeerLeft = new Listeners<(peerId: string) => void>();
  readonly onRemoteState = new Listeners<(s: PlayerSnapshot) => void>();
  readonly onItemSpawn = new Listeners<(items: CollectibleInfo[]) => void>();
  readonly onItemRemoved = new Listeners<(id: string, by: string) => void>();
  /** Host only: a peer wants an item. Handler should validate and call confirmItemRemoved. */
  readonly onItemClaim = new Listeners<(id: string, by: string) => void>();
  /** Host only: a new peer needs the world state. */
  readonly onWorldSyncRequested = new Listeners<(peerId: string) => void>();
  readonly onFire = new Listeners<(from: string, w: WeaponId, origin: Vec3, target: Vec3, charge: number) => void>();
  readonly onHit = new Listeners<(from: string, dmg: number, w: WeaponId, dir: Vec3) => void>();
  readonly onKnockout = new Listeners<(victim: string, by: string) => void>();
  readonly onPeerAppearance = new Listeners<(peerId: string, appearance: unknown) => void>();
  readonly onWorldSync = new Listeners<(seed: number, items: CollectibleInfo[], dayTime: number) => void>();
  readonly onGame = new Listeners<(from: string, msg: GameMsg) => void>();
  /** Voice chat: a peer's audio arrived. */
  readonly onPeerStream = new Listeners<(peerId: string, stream: MediaStream) => void>();

  constructor(private profile: Omit<PlayerProfile, 'id'>, private readonly progress: () => Progress) {}

  get localId(): string {
    return this.transport.localId;
  }

  get inSession(): boolean {
    return this.role !== 'solo';
  }

  /** Voice chat is only for private games (with other players in them). */
  get voiceAllowed(): boolean {
    return this.inSession && this.transport instanceof TrysteroTransport; // public and private games
  }

  /** Voice chat: start / stop sending our mic to one peer. */
  sendStream(stream: MediaStream, peerId: string, on: boolean): void {
    const t = this.transport;
    if (!(t instanceof TrysteroTransport)) return;
    if (on) t.addStream(stream, peerId);
    else t.removeStream(stream, peerId);
  }

  /** True when this peer owns the shared world (always true solo). */
  get isHost(): boolean {
    return this.role !== 'guest';
  }

  get hostId(): string {
    return this.role === 'guest' ? this.hostPeer ?? '' : this.localId;
  }

  get peerCount(): number {
    return this.transport.peers().length;
  }

  /** Everyone in the room (us first), with names. */
  players(): { id: string; name: string; host: boolean; you: boolean }[] {
    const out = [{ id: this.localId, name: this.profile.name, host: this.isHost && this.inSession, you: true }];
    for (const id of this.transport.peers()) {
      out.push({ id, name: this.profiles.get(id)?.name ?? 'Joining…', host: id === this.hostPeer, you: false });
    }
    return out;
  }

  nameOf(id: string): string {
    return id === this.localId ? this.profile.name : this.profiles.get(id)?.name ?? 'A hamster';
  }

  get invite(): string {
    return this.code ? inviteLink(this.code) : '';
  }

  /** On load: an invite link (?room=CODE) joins that game straight away. */
  async start(): Promise<void> {
    const code = normalizeRoomCode(new URLSearchParams(location.search).get('room') ?? '');
    if (code) await this.join(code);
  }

  /** Start hosting a new game. */
  async host(pub: boolean): Promise<void> {
    this.leave();
    // Codes are short, so skip any a public game is already using
    const code = makeRoomCode(this.lobby.list().map((g) => g.code));
    this.isPublic = pub;
    if (!(await this.connect(code))) return;
    this.role = 'host';
    this.hostPeer = null;
    this.code = code;
    this.hostedAt = performance.now();
    this.setStatus('online');
    this.advertise();
    this.onBecameHost.emit();
    this.onSession.emit();
  }

  /** Join someone's game by its code. */
  async join(rawCode: string): Promise<boolean> {
    const code = normalizeRoomCode(rawCode);
    if (!code) { this.fail('That doesn\'t look like a game code (3 letters/numbers, like K7P).'); return false; }
    this.leave();
    if (!(await this.connect(code))) return false;
    this.role = 'guest';
    this.code = code;
    this.hostPeer = null;
    this.setStatus('connecting');
    this.onSession.emit();
    // Nobody there? Give up after a while
    clearTimeout(this.findTimer);
    this.findTimer = window.setTimeout(() => {
      if (this.role === 'guest' && !this.hostPeer) {
        this.leave();
        this.fail(`Couldn't find a game with code ${code}. Check the code, or the host may have left.`);
      }
    }, 20_000);
    return true;
  }

  /** Back to single-player. */
  leave(): void {
    clearTimeout(this.findTimer);
    if (this.role === 'solo' && this.transport instanceof LocalTransport) return;
    this.transport.disconnect();
    this.transport = new LocalTransport();
    this.role = 'solo';
    this.code = null;
    this.hostPeer = null;
    this.profiles.clear();
    this.lobby.advertise(null);
    this.setStatus('offline');
    this.onSession.emit();
  }

  /** Host: list (or unlist) this game in the public lobby. */
  setPublic(pub: boolean): void {
    this.isPublic = pub;
    if (this.role === 'host') {
      this.transport.broadcast({ type: 'host', pub });
      this.advertise();
    }
    this.onSession.emit();
  }

  /** Host: where we are, for the public listing. */
  setWhere(where: string): void {
    if (where === this.where) return;
    this.where = where;
    this.advertise();
  }

  private advertise(): void {
    if (this.role === 'host' && this.isPublic && this.code) {
      this.lobby.advertise({ code: this.code, host: this.profile.name, players: 1 + this.peerCount, max: MAX_PLAYERS, where: this.where });
    } else this.lobby.advertise(null);
  }

  private async connect(code: string): Promise<boolean> {
    this.problem = '';
    this.setStatus('connecting');
    const t = new TrysteroTransport();
    try {
      await t.connect(code);
    } catch (err) {
      console.warn('[net] could not connect:', err);
      this.fail('Couldn\'t reach the matchmaking relays. Check your internet connection.');
      return false;
    }
    t.onError.add((e) => {
      if (e.code === 'room-full') { this.leave(); this.fail(`That game is full (${MAX_PLAYERS} hamsters max).`); }
      else if (e.code === 'peer-connect-failed') {
        this.problem = e.turnConfigured
          ? 'Couldn\'t connect directly to a player, even through the relay.'
          : 'Couldn\'t connect directly to a player (their network may need a TURN relay, coming later).';
        this.onSession.emit();
      }
    });
    this.transport = t;
    t.onStream.add((peerId, stream) => this.onPeerStream.emit(peerId, stream));
    this.wireTransport();
    return true;
  }

  private fail(msg: string): void {
    this.problem = msg;
    this.setStatus(this.inSession ? this.status : 'error');
    this.onSession.emit();
  }

  private hello(to: string): void {
    this.transport.sendTo(to, { type: 'hello', v: PROTOCOL_VERSION, profile: { id: this.localId, ...this.profile }, role: this.isHost ? 'host' : 'guest', fresh: this.isHost && this.freshHost, pub: this.isPublic, prog: this.progress() });
  }

  private wireTransport(): void {
    const t = this.transport;
    t.onPeerJoin((peerId) => {
      this.hello(peerId);
      if (this.isHost) this.onWorldSyncRequested.emit(peerId);
      this.advertise();
      this.onSession.emit();
    });
    t.onPeerLeave((peerId) => {
      this.profiles.delete(peerId);
      this.onPeerLeft.emit(peerId);
      if (peerId === this.hostPeer) this.electHost();
      this.advertise();
      this.onSession.emit();
    });
    t.onMessage((from, msg) => this.handle(from, msg));
  }

  /** The host left: the remaining player with the lowest id takes over. */
  private electHost(): void {
    this.hostPeer = null;
    const next = [this.localId, ...this.transport.peers()].sort()[0];
    if (next === this.localId) {
      this.role = 'host';
      this.transport.broadcast({ type: 'host', pub: this.isPublic });
      this.advertise();
      this.onBecameHost.emit();
    } else this.hostPeer = next; // they'll confirm with a 'host' message
    this.onSession.emit();
  }

  private handle(from: string, msg: NetMessage): void {
    switch (msg.type) {
      case 'hello': {
        if (msg.v !== PROTOCOL_VERSION) {
          console.warn(`[net] peer ${from} protocol v${msg.v} != v${PROTOCOL_VERSION}`);
          return;
        }
        const profile = { ...msg.profile, id: from, name: String(msg.profile?.name ?? 'Hamster').slice(0, 24) };
        const isNew = !this.profiles.has(from);
        this.profiles.set(from, profile);
        if (msg.role === 'host' && from !== this.localId) this.acceptHost(from, !!msg.pub, !!msg.fresh);
        if (isNew) this.onPeerJoined.emit(profile);
        if (msg.prog && this.isHost) this.onGame.emit(from, { type: 'prog', prog: msg.prog });
        this.onSession.emit();
        break;
      }
      case 'host':
        this.acceptHost(from, msg.pub);
        break;
      case 'state':
        if (msg.s.id === from) this.onRemoteState.emit(msg.s);
        break;
      case 'world-sync':
        if (from === this.hostId) this.onWorldSync.emit(msg.seed, msg.items, msg.dayTime);
        break;
      case 'item-spawn':
        if (from === this.hostId) this.onItemSpawn.emit(msg.items);
        break;
      case 'item-claim':
        if (this.isHost) this.onItemClaim.emit(msg.id, from);
        break;
      case 'item-removed':
        if (from === this.hostId) this.onItemRemoved.emit(msg.id, msg.by);
        break;
      case 'fire':
        if (WEAPON_IDS.includes(msg.w)) this.onFire.emit(from, msg.w, msg.o, msg.target, Math.min(1, Math.max(0, Number(msg.c) || 0)));
        break;
      case 'hit':
        if (msg.target === this.localId && Number.isFinite(msg.dmg) && msg.dmg >= 0 && msg.dmg <= 200) this.onHit.emit(from, msg.dmg, msg.w, msg.dir);
        break;
      case 'ko':
        this.onKnockout.emit(msg.victim, msg.by);
        break;
      case 'appearance':
        this.onPeerAppearance.emit(from, msg.appearance);
        break;
      case 'chat':
      case 'world-event':
        break;
      default:
        if (FROM_HOST.has(msg.type) && from !== this.hostId) return;
        if (TO_HOST.has(msg.type) && !this.isHost) return;
        this.onGame.emit(from, msg as GameMsg);
    }
  }

  /** Someone says they're the host. */
  private get freshHost(): boolean {
    return performance.now() - this.hostedAt < 15_000;
  }

  private acceptHost(from: string, pub: boolean, theyreFresh = false): void {
    if (this.role === 'host' && (this.freshHost || theyreFresh)) {
      // Someone just started hosting on a code that's already in use (codes are short). A game that
      // was already running keeps the code; a brand-new host moves to a fresh one. Two brand-new
      // hosts: the higher id moves.
      const iMove = this.freshHost && (!theyreFresh || from < this.localId);
      if (iMove) {
        void this.host(this.isPublic).then(() => {
          this.problem = `That code was already taken, so your game moved to ${this.code}.`;
          this.onSession.emit();
        });
      }
      return;
    }
    // A guest that already has a host ignores a brand-new host who wandered in on the same code (they'll move)
    if (this.role === 'guest' && this.hostPeer && theyreFresh) return;
    if (this.role === 'host') {
      // Two hosts (e.g. both thought the old host left): the lowest id wins
      if (from > this.localId) return;
      this.role = 'guest';
      this.lobby.advertise(null);
    }
    this.hostPeer = from;
    this.isPublic = pub;
    clearTimeout(this.findTimer);
    this.setStatus('online');
    this.onSession.emit();
  }

  private setStatus(s: NetStatus): void {
    this.status = s;
    this.onStatus.emit(s);
  }

  /** Call every fixed tick with the local hamster's snapshot; sends at CONFIG.net.sendHz. */
  update(dt: number, snapshot: Omit<PlayerSnapshot, 'id' | 'seq' | 't'>): void {
    if (this.transport.peers().length === 0) return;
    this.sendAccumulator += dt;
    if (this.sendAccumulator < 1 / CONFIG.net.sendHz) return;
    this.sendAccumulator = 0;
    this.transport.broadcast(
      { type: 'state', s: { ...snapshot, id: this.localId, seq: this.seq++, t: performance.now() } },
      { reliable: false },
    );
  }

  /** Send a game message to everyone, or to one peer. */
  send(msg: GameMsg, to?: string, reliable = true): void {
    if (to) this.transport.sendTo(to, msg, { reliable });
    else this.transport.broadcast(msg, { reliable });
  }

  /** Guest: send to the host. */
  toHost(msg: GameMsg, reliable = true): void {
    if (this.role === 'guest' && this.hostPeer) this.transport.sendTo(this.hostPeer, msg, { reliable });
  }

  /**
   * Ask to collect an item. Returns true if granted immediately (we are host).
   * Otherwise the claim is forwarded and the result arrives via onItemRemoved.
   */
  claimItem(id: string): boolean {
    if (this.isHost) {
      this.confirmItemRemoved(id, this.localId);
      return true;
    }
    this.transport.sendTo(this.hostId, { type: 'item-claim', id });
    return false;
  }

  sendFire(w: WeaponId, origin: Vec3, target: Vec3, charge?: number): void {
    // Rare, high-impact shots go reliable; streams of seeds can drop
    this.transport.broadcast({ type: 'fire', w, o: origin, target, c: charge }, { reliable: w !== 'seed' && w !== 'scatter' });
  }

  sendHit(target: string, dmg: number, w: WeaponId, dir: Vec3): void {
    this.transport.sendTo(target, { type: 'hit', target, dmg, w, dir });
  }

  sendKnockout(by: string): void {
    this.transport.broadcast({ type: 'ko', victim: this.localId, by });
  }

  /** Update our profile (e.g. after customizing) and tell peers. */
  setProfile(profile: Omit<PlayerProfile, 'id'>): void {
    const renamed = profile.name !== this.profile.name;
    this.profile = profile;
    this.transport.broadcast({ type: 'appearance', appearance: profile.appearance });
    if (renamed) for (const id of this.transport.peers()) this.hello(id);
    this.advertise();
  }

  /** Host: tell everyone an item is gone and who earned it. */
  confirmItemRemoved(id: string, by: string): void {
    this.transport.broadcast({ type: 'item-removed', id, by });
  }

  /** Host: announce freshly spawned items. */
  announceSpawn(items: CollectibleInfo[]): void {
    if (this.isHost) this.transport.broadcast({ type: 'item-spawn', items });
  }

  /** Host: send a full world snapshot to one peer. */
  sendWorldSync(peerId: string, seed: number, items: CollectibleInfo[], dayTime: number): void {
    this.transport.sendTo(peerId, { type: 'world-sync', seed, items, dayTime });
  }

  dispose(): void {
    this.leave();
  }
}
