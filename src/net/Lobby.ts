import { joinRoom, type Room } from 'trystero';
import { APP_ID, LOBBY_ROOM, MAX_PLAYERS, normalizeRoomCode, resolveIce } from './netConfig';
import { Listeners } from './Transport';

/** One public game, as its host advertises it. */
export interface PublicGame {
  code: string;
  host: string;
  players: number;
  max: number;
  /** Where the host is (e.g. "🏝️ Rat Island"). */
  where: string;
  /** Local time we last heard from it (ms). */
  seen: number;
}

/**
 * The public-games list, without a server: every public host also sits in one
 * well-known Trystero room and announces its game there every few seconds;
 * anyone browsing joins the same room and lists what they hear. Private games
 * never announce, so the only way in is their code.
 *
 * Note: the lobby is a full mesh (everyone in it connects to everyone), which is
 * fine for tens of people. Listings aren't verified (anyone could fake one).
 */
export class Lobby {
  private room: Room | null = null;
  private send: ((ad: string) => Promise<void>) | null = null;
  private joining: Promise<void> | null = null;
  private readonly games = new Map<string, PublicGame>();
  private ad: Omit<PublicGame, 'seen'> | null = null;
  private browsing = false;
  private timer = 0;
  readonly onChange = new Listeners<(games: PublicGame[]) => void>();

  /** Public games heard from in the last 12 seconds, fullest first. */
  list(): PublicGame[] {
    const now = performance.now();
    for (const [k, g] of this.games) if (now - g.seen > 12_000) this.games.delete(k);
    return [...this.games.values()].sort((a, b) => b.players - a.players || a.code.localeCompare(b.code));
  }

  /** Show the list (the Join tab is open). */
  browse(on: boolean): void {
    this.browsing = on;
    this.sync();
  }

  /** Advertise our game (public host) or stop (private / not hosting). */
  advertise(ad: Omit<PublicGame, 'seen'> | null): void {
    this.ad = ad;
    this.sync();
    if (ad) this.announce();
  }

  private sync(): void {
    const want = this.browsing || !!this.ad;
    if (want && !this.room && !this.joining) this.joining = this.join().finally(() => (this.joining = null));
    if (!want && this.room) this.leave();
  }

  private async join(): Promise<void> {
    const ice = await resolveIce();
    const room = joinRoom({ appId: APP_ID, identity: 'none', ...(ice.turnConfig ? { turnConfig: ice.turnConfig } : {}) }, LOBBY_ROOM);
    this.room = room;
    const act = room.makeAction<string>('ad');
    this.send = (d) => act.send(d);
    act.onMessage((raw) => this.heard(raw));
    // Someone new arrived: tell them about our game right away
    room.onPeerJoin(() => this.announce());
    this.timer = window.setInterval(() => { this.announce(); this.onChange.emit(this.list()); }, 3000);
  }

  private leave(): void {
    clearInterval(this.timer);
    const room = this.room;
    this.room = null;
    this.send = null;
    void room?.leave().catch(() => undefined);
    this.games.clear();
  }

  private announce(): void {
    if (this.ad && this.send) void this.send(JSON.stringify(this.ad)).catch(() => undefined);
  }

  private heard(raw: unknown): void {
    if (typeof raw !== 'string' || raw.length > 400) return;
    try {
      const d = JSON.parse(raw) as Partial<PublicGame>;
      const code = typeof d.code === 'string' ? normalizeRoomCode(d.code) : null;
      if (!code || code === this.ad?.code) return;
      this.games.set(code, {
        code,
        host: String(d.host ?? 'Hamster').slice(0, 24),
        players: Math.max(1, Math.min(MAX_PLAYERS, Number(d.players) || 1)),
        max: MAX_PLAYERS,
        where: String(d.where ?? '').slice(0, 32),
        seen: performance.now(),
      });
      this.onChange.emit(this.list());
    } catch {
      /* ignore junk */
    }
  }
}
